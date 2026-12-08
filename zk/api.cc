#include "api.h"

#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

#include "algebra/crt.h"
#include "algebra/crt_convolution.h"
#include "algebra/reed_solomon.h"
#include "arrays/dense.h"
#include "circuit.h"
#include "circuits/compiler/compiler.h"
#include "circuits/logic/compiler_backend.h"
#include "circuits/logic/logic.h"
#include "prover.h"
#include "random/secure_random_engine.h"
#include "random/transcript.h"
#include "sumcheck/circuit.h"
#include "util/readbuffer.h"
#include "witness.h"
#include "zk/zk_proof.h"
#include "zk/zk_prover.h"
#include "zk/zk_verifier.h"

namespace {

using wallet_proof::Field;
using wallet_proof::Nat;
using CompilerBackendType = proofs::CompilerBackend<Field>;
using LogicType = proofs::Logic<Field, CompilerBackendType>;
using Convolution = proofs::CrtConvolutionFactory<proofs::CRT256<Field>, Field>;
using RSFactory = proofs::ReedSolomonFactory<Field, Convolution>;

// Longfellow's version 7 parameters, about 109 bits of statistical security:
// https://github.com/google/longfellow-zk/blob/80ed72e3cb505952a7e027aa2ee98aec7fded952/lib/circuits/mdoc/mdoc_zk.h#L36-L37
constexpr size_t kLigeroRate = 7;
constexpr size_t kLigeroQueries = 132;
constexpr size_t kTranscriptVersion = 7;
constexpr char kTranscriptLabel[] = "wallet-proof zk v1";
constexpr size_t kTranscriptLabelBytes = sizeof(kTranscriptLabel) - 1;
constexpr size_t kInstances = 1;

const Field& field() { return proofs::p256k1_base; }

const proofs::Circuit<Field>& circuit() {
  static const std::unique_ptr<proofs::Circuit<Field>> built = [] {
    proofs::QuadCircuit<Field> q(field());
    const CompilerBackendType backend(&q);
    const LogicType lc(&backend, field());
    const auto digest = lc.eltw_input();
    const auto address = lc.eltw_input();
    q.private_input();
    wallet_proof::EthSignatureCircuit<LogicType>::Witness witness;
    witness.input(lc);
    wallet_proof::EthSignatureCircuit<LogicType>(lc).assert_signature(digest, address, witness);
    return q.mkcircuit(kInstances);
  }();
  return *built;
}

const RSFactory& reed_solomon() {
  static const Convolution convolution(field());
  static const RSFactory factory(convolution, field());
  return factory;
}

bool below_order(const Nat& digest) { return digest < proofs::n256k1_order; }

void fill_public_inputs(proofs::DenseFiller<Field>& filler, const Nat& digest, const Nat& address) {
  filler.push_back(field().one());
  filler.push_back(field().to_montgomery(digest));
  filler.push_back(field().to_montgomery(address));
}

}

namespace wallet_proof {

ZkStatus prove_statement(const SignatureInputs& in, std::vector<uint8_t>& bytes) {
  proofs::Dense<Field> inputs(kInstances, circuit().ninputs);
  proofs::DenseFiller<Field> filler(inputs);
  fill_public_inputs(filler, in.digest, in.address);
  if (!fill_private_inputs(filler, in)) return ZK_BAD_INPUT;

  proofs::ZkProof<Field> proof(circuit(), kLigeroRate, kLigeroQueries);
  proofs::Transcript transcript(reinterpret_cast<const uint8_t*>(kTranscriptLabel),
                                kTranscriptLabelBytes, kTranscriptVersion);
  proofs::SecureRandomEngine random;
  proofs::ZkProver<Field, RSFactory> prover(circuit(), field(), reed_solomon());
  prover.commit(proof, inputs, transcript, random);
  if (!prover.prove(proof, inputs, transcript)) return ZK_PROVE_FAILED;

  proof.write(bytes, field());
  return ZK_OK;
}

}

extern "C" {

uint8_t* zk_alloc(uint32_t bytes) { return static_cast<uint8_t*>(std::malloc(bytes)); }

void zk_free(uint8_t* pointer) { std::free(pointer); }

int32_t zk_prove(const uint8_t* digest, const uint8_t* address, const uint8_t* public_key,
                 const uint8_t* signature, uint8_t** proof_out, uint32_t* proof_len) {
  const wallet_proof::SignatureInputs in =
      wallet_proof::parse_inputs(digest, address, public_key, signature);
  if (!below_order(in.digest)) return ZK_BAD_INPUT;
  std::vector<uint8_t> bytes;
  const ZkStatus status = wallet_proof::prove_statement(in, bytes);
  if (status != ZK_OK) return status;

  uint8_t* buffer = zk_alloc(uint32_t(bytes.size()));
  if (buffer == nullptr) return ZK_PROVE_FAILED;
  std::memcpy(buffer, bytes.data(), bytes.size());
  *proof_out = buffer;
  *proof_len = uint32_t(bytes.size());
  return ZK_OK;
}

int32_t zk_verify(const uint8_t* digest, const uint8_t* address, const uint8_t* proof_bytes,
                  uint32_t proof_len) {
  const Nat digest_value = wallet_proof::nat_of_big_endian(digest);
  if (!below_order(digest_value)) return 0;

  proofs::ZkProof<Field> proof(circuit(), kLigeroRate, kLigeroQueries);
  proofs::ReadBuffer reader(proof_bytes, proof_len);
  if (!proof.read(reader, field()) || reader.remaining() != 0) return 0;

  proofs::Dense<Field> inputs(kInstances, circuit().npub_in);
  proofs::DenseFiller<Field> filler(inputs);
  fill_public_inputs(filler, digest_value, wallet_proof::nat_of_address(address));

  proofs::ZkVerifier<Field, RSFactory> verifier(circuit(), reed_solomon(), kLigeroRate,
                                                kLigeroQueries, field());
  proofs::Transcript transcript(reinterpret_cast<const uint8_t*>(kTranscriptLabel),
                                kTranscriptLabelBytes, kTranscriptVersion);
  verifier.recv_commitment(proof, transcript);
  return verifier.verify(proof, inputs, transcript) ? 1 : 0;
}
}
