#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <map>
#include <optional>
#include <string>
#include <vector>

#include "api.h"
#include "circuit.h"
#include "circuits/logic/evaluation_backend.h"
#include "circuits/logic/logic.h"
#include "prover.h"

namespace {

using Bytes = std::vector<uint8_t>;

int failures = 0;

void expect(const char* name, bool passed) {
  std::printf("%s %s\n", passed ? "ok  " : "FAIL", name);
  failures += passed ? 0 : 1;
}

constexpr size_t kHexDigitsPerByte = 2;
constexpr int kHexRadix = 16;

Bytes from_hex(const std::string& hex) {
  Bytes bytes(hex.size() / kHexDigitsPerByte);
  for (size_t i = 0; i < bytes.size(); ++i)
    bytes[i] = uint8_t(std::stoi(hex.substr(kHexDigitsPerByte * i, kHexDigitsPerByte), nullptr, kHexRadix));
  return bytes;
}

Bytes concat(const Bytes& a, const Bytes& b) {
  Bytes out = a;
  out.insert(out.end(), b.begin(), b.end());
  return out;
}

struct Vector {
  Bytes digest, address, public_key, signature, zero_digest_signature;
};

std::optional<Vector> read_vector(const char* path) {
  const std::map<std::string, size_t> widths = {
      {"e", wallet_proof::kCoordinateBytes},      {"addr", wallet_proof::kAddressBytes},
      {"pk_x", wallet_proof::kCoordinateBytes},   {"pk_y", wallet_proof::kCoordinateBytes},
      {"r", wallet_proof::kCoordinateBytes},      {"s", wallet_proof::kCoordinateBytes},
      {"zero_r", wallet_proof::kCoordinateBytes}, {"zero_s", wallet_proof::kCoordinateBytes}};
  std::map<std::string, Bytes> fields;
  std::ifstream in(path);
  std::string key, value;
  while (in >> key >> value) fields[key] = from_hex(value);
  for (const auto& [name, width] : widths) {
    if (fields[name].size() != width) {
      std::printf("FAIL vectors: %s is missing or not %zu bytes\n", name.c_str(), width);
      return std::nullopt;
    }
  }
  return Vector{fields["e"], fields["addr"], concat(fields["pk_x"], fields["pk_y"]),
                concat(fields["r"], fields["s"]), concat(fields["zero_r"], fields["zero_s"])};
}

struct Proved {
  int32_t status;
  Bytes proof;
};

Proved prove(const Vector& v) {
  uint8_t* proof = nullptr;
  uint32_t length = 0;
  const int32_t status = zk_prove(v.digest.data(), v.address.data(), v.public_key.data(),
                                  v.signature.data(), &proof, &length);
  if (status != ZK_OK) return {status, {}};
  Bytes out(proof, proof + length);
  zk_free(proof);
  return {status, out};
}

bool verify(const Bytes& digest, const Bytes& address, const Bytes& proof) {
  return zk_verify(digest.data(), address.data(), proof.data(), uint32_t(proof.size())) == 1;
}

bool decomposition_fails(const proofs::Fp256k1Nat& value, const proofs::Fp256k1Nat& encoded) {
  using Field = proofs::Fp256k1Base;
  using Backend = proofs::EvaluationBackend<Field>;
  using LogicType = proofs::Logic<Field, Backend>;
  const Field& f = proofs::p256k1_base;
  constexpr bool kPanicOnAssertionFailure = false;
  const Backend backend(f, kPanicOnAssertionFailure);
  const LogicType lc(&backend, f);
  wallet_proof::EthSignatureCircuit<LogicType> circuit(lc);
  LogicType::bitvec<wallet_proof::kKeyBits> bits;
  for (size_t i = 0; i < wallet_proof::kKeyBits; ++i) bits[i] = lc.bit(encoded.bit(i));
  circuit.assert_decomposition(lc.konst(f.to_montgomery(value)), bits);
  return backend.assertion_failed();
}

}

int main(int argc, char** argv) {
  constexpr int kVectorsArgument = 1;
  constexpr int kForeignProofArgument = 2;
  constexpr int kUsageExit = 2;
  if (argc <= kVectorsArgument) {
    std::printf("usage: circuit_test <vectors.txt> [proof made elsewhere for the same vectors]\n");
    return kUsageExit;
  }
  const std::optional<Vector> vector = read_vector(argv[kVectorsArgument]);
  if (!vector) return 1;
  const Vector& v = *vector;
  const Proved honest = prove(v);
  const Bytes& proof = honest.proof;
  expect("honest_proof_verifies", honest.status == ZK_OK && verify(v.digest, v.address, proof));
  if (honest.status != ZK_OK) return 1;

  Bytes other_address = v.address;
  other_address.back() ^= 1;
  expect("wrong_address_rejected", !verify(v.digest, other_address, proof));
  Vector other_owner = v;
  other_owner.address = other_address;
  expect("proving_for_another_address_fails", prove(other_owner).status == ZK_PROVE_FAILED);

  Bytes other_digest = v.digest;
  other_digest.back() ^= 1;
  expect("digest_one_bit_off_rejected", !verify(other_digest, v.address, proof));

  Bytes tampered = proof;
  tampered[tampered.size() / 2] ^= 1;
  expect("tampered_proof_rejected", !verify(v.digest, v.address, tampered));

  Bytes truncated(proof.begin(), proof.end() - 1);
  expect("truncated_proof_rejected", !verify(v.digest, v.address, truncated));

  Vector at_order = v;
  at_order.digest = from_hex("fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");
  at_order.signature = v.zero_digest_signature;
  Bytes proof_skipping_range_check;
  const ZkStatus status_skipping_range_check = wallet_proof::prove_statement(
      wallet_proof::parse_inputs(at_order.digest.data(), at_order.address.data(),
                                 at_order.public_key.data(), at_order.signature.data()),
      proof_skipping_range_check);
  const bool refused_without_prover_check =
      status_skipping_range_check == ZK_OK &&
      !verify(at_order.digest, v.address, proof_skipping_range_check);
  expect("digest_at_order_rejected",
         prove(at_order).status == ZK_BAD_INPUT && refused_without_prover_check);

  const proofs::Fp256k1Nat one(1);
  proofs::Fp256k1Nat one_plus_p = proofs::p256k1_base.m_;
  one_plus_p.add(one);
  expect("canonical_key_bits_pass", !decomposition_fails(one, one));
  expect("noncanonical_key_bits_fail", decomposition_fails(one, one_plus_p));

  if (argc > kForeignProofArgument) {
    std::ifstream file(argv[kForeignProofArgument], std::ios::binary);
    const Bytes foreign((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
    expect("proof_made_elsewhere_verifies", !foreign.empty() && verify(v.digest, v.address, foreign));
  }

  const Proved second = prove(v);
  expect("second_proof_in_same_process_verifies",
         second.status == ZK_OK && verify(v.digest, v.address, second.proof));

  return failures == 0 ? 0 : 1;
}
