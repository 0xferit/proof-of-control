#ifndef WALLET_PROOF_ZK_WITNESS_H_
#define WALLET_PROOF_ZK_WITNESS_H_

#include <cstdint>
#include <cstring>

#include "arrays/dense.h"
#include "circuit.h"
#include "circuits/ecdsa/verify_witness.h"
#include "circuits/tests/sha3/sha3_witness.h"
#include "ec/p256k1.h"

namespace wallet_proof {

using Field = proofs::Fp256k1Base;
using Nat = proofs::Fp256k1Nat;

/** Reads `bytes` as a big-endian number of `kCoordinateBytes` bytes. */
inline Nat nat_of_big_endian(const uint8_t* bytes) {
  uint8_t little_endian[kCoordinateBytes];
  for (size_t i = 0; i < kCoordinateBytes; ++i) little_endian[i] = bytes[kCoordinateBytes - 1 - i];
  return Nat::of_bytes(little_endian);
}

/** Reads a 20-byte address as the number its last 20 bytes of a coordinate-sized word hold. */
inline Nat nat_of_address(const uint8_t* address) {
  uint8_t padded[kCoordinateBytes] = {};
  std::memcpy(padded + kAddressOffset, address, kAddressBytes);
  return nat_of_big_endian(padded);
}

/** The inputs to one proof, already parsed into numbers. */
struct SignatureInputs {
  Nat digest, address, pk_x, pk_y, r, s;
};

/** Parses the byte layouts `zk_prove` takes (see api.h). */
inline SignatureInputs parse_inputs(const uint8_t* digest, const uint8_t* address,
                                    const uint8_t* public_key, const uint8_t* signature) {
  return {nat_of_big_endian(digest),
          nat_of_address(address),
          nat_of_big_endian(public_key),
          nat_of_big_endian(public_key + kCoordinateBytes),
          nat_of_big_endian(signature),
          nat_of_big_endian(signature + kCoordinateBytes)};
}

/**
 * Appends the private inputs of `EthSignatureCircuit::Witness`, in its declaration order.
 * Returns false when Longfellow cannot build the signature witness; inputs that build one but
 * fail another of the circuit's checks make the prover fail instead.
 */
inline bool fill_private_inputs(proofs::DenseFiller<Field>& filler, const SignatureInputs& in) {
  const Field& f = proofs::p256k1_base;
  const auto pk_x = f.to_montgomery(in.pk_x), pk_y = f.to_montgomery(in.pk_y);
  filler.push_back(pk_x);
  filler.push_back(pk_y);
  proofs::VerifyWitness3<proofs::P256k1, proofs::Fp256k1Scalar> signature(proofs::p256k1_scalar,
                                                                         proofs::p256k1);
  if (!signature.compute_witness(pk_x, pk_y, in.digest, in.r, in.s)) return false;
  signature.fill_witness(filler);
  for (size_t i = 0; i < kKeyBits; ++i) filler.push_back(f.of_scalar(in.pk_x.bit(i)));
  for (size_t i = 0; i < kKeyBits; ++i) filler.push_back(f.of_scalar(in.pk_y.bit(i)));

  uint8_t block[kKeccakRateBytes] = {};
  for (size_t m = 0; m < kCoordinateBytes; ++m) {
    for (size_t b = 0; b < kBitsPerByte; ++b) {
      const size_t bit = (kCoordinateBytes - 1 - m) * kBitsPerByte + b;
      block[m] |= uint8_t(in.pk_x.bit(bit) << b);
      block[kCoordinateBytes + m] |= uint8_t(in.pk_y.bit(bit) << b);
    }
  }
  block[kPublicKeyBytes] = kKeccakFirstPad;
  block[kKeccakRateBytes - 1] |= kKeccakLastPad;
  uint64_t state[kKeccakLanesPerRow][kKeccakLanesPerRow] = {};
  for (size_t i = 0; i < kKeccakRateBytes / kLaneBytes; ++i) {
    uint64_t lane = 0;
    for (size_t b = 0; b < kLaneBytes; ++b)
      lane |= uint64_t(block[i * kLaneBytes + b]) << (kBitsPerByte * b);
    state[i % kKeccakLanesPerRow][i / kKeccakLanesPerRow] = lane;
  }
  proofs::Sha3Witness::BlockWitness keccak;
  proofs::Sha3Witness::compute_witness_block(state, keccak);
  proofs::Sha3Witness::fill_witness(filler, keccak, f);
  return true;
}

}

#endif
