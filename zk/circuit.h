#ifndef WALLET_PROOF_ZK_CIRCUIT_H_
#define WALLET_PROOF_ZK_CIRCUIT_H_

#include <climits>
#include <cstddef>
#include <cstdint>

#include "circuits/ecdsa/verify_circuit.h"
#include "circuits/tests/sha3/sha3_circuit.h"
#include "ec/p256k1.h"

namespace wallet_proof {

constexpr size_t kBitsPerByte = CHAR_BIT;
constexpr size_t kCoordinateBytes = proofs::Fp256k1Nat::kBytes;
constexpr size_t kKeyBits = proofs::Fp256k1Nat::kBits;
constexpr size_t kPublicKeyBytes = 2 * kCoordinateBytes;
constexpr size_t kKeccakRateBytes = 136;
constexpr size_t kLaneBytes = sizeof(uint64_t);
constexpr size_t kLaneBits = kLaneBytes * kBitsPerByte;
constexpr size_t kKeccakLanesPerRow = 5;
constexpr size_t kAddressBytes = 20;
constexpr size_t kAddressOffset = kCoordinateBytes - kAddressBytes;
constexpr size_t kAddressBits = kAddressBytes * kBitsPerByte;
constexpr uint8_t kKeccakFirstPad = 0x01;
constexpr uint8_t kKeccakLastPad = 0x80;

/**
 * The statement of an answer, over the secp256k1 base field: the public key (x, y) produced a
 * valid ECDSA signature over `digest`, and the last 20 bytes of keccak256(x || y) are `address`.
 * Only `digest` and `address` are public inputs; the key, the signature and every intermediate
 * value are private.
 */
template <class Logic>
class EthSignatureCircuit {
 public:
  using EltW = typename Logic::EltW;
  using Bits = typename Logic::template bitvec<kKeyBits>;
  using AddressBits = typename Logic::template bitvec<kAddressBits>;
  using v8 = typename Logic::v8;
  using Lane = typename Logic::template bitvec<kLaneBits>;
  using Verify = proofs::VerifyCircuit<Logic, proofs::Fp256k1Base, proofs::P256k1>;
  using Keccak = proofs::Sha3Circuit<Logic>;

  /** The private inputs, declared in the order the witness filler writes them. */
  struct Witness {
    EltW pk_x, pk_y;
    typename Verify::Witness signature;
    Bits x_bits, y_bits;
    typename Keccak::BlockWitness keccak;

    void input(const Logic& lc) {
      pk_x = lc.eltw_input();
      pk_y = lc.eltw_input();
      signature.input(lc);
      x_bits = lc.template vinput<kKeyBits>();
      y_bits = lc.template vinput<kKeyBits>();
      keccak.input(lc);
    }
  };

  explicit EthSignatureCircuit(const Logic& lc) : lc_(lc) {
    for (size_t i = 0; i < kKeyBits; ++i) modulus_bits_[i] = lc_.bit(lc_.f_.m_.bit(i));
  }

  /** `bits` is the unique encoding of `value`: they sum to it and encode a number below p. */
  void assert_decomposition(EltW value, const Bits& bits) const {
    lc_.assert_eq(value, as_scalar<kKeyBits>(bits));
    lc_.assert1(lc_.vlt(bits, modulus_bits_));
  }

  void assert_signature(EltW digest, EltW address, const Witness& w) const {
    Verify verify(lc_, proofs::p256k1, proofs::n256k1_order);
    verify.verify_signature3(w.pk_x, w.pk_y, digest, w.signature);
    assert_decomposition(w.pk_x, w.x_bits);
    assert_decomposition(w.pk_y, w.y_bits);
    lc_.assert_eq(address, as_scalar<kAddressBits>(address_bits(w)));
  }

 private:
  template <size_t N>
  EltW as_scalar(const typename Logic::template bitvec<N>& bits) const {
    EltW sum = lc_.konst(lc_.f_.zero());
    auto power = lc_.f_.one();
    for (size_t i = 0; i < N; ++i) {
      sum = lc_.axpy(sum, power, lc_.eval(bits[i]));
      power = lc_.f_.mulf(power, lc_.f_.two());
    }
    return sum;
  }

  AddressBits address_bits(const Witness& w) const {
    v8 block[kKeccakRateBytes];
    for (auto& byte : block) byte = lc_.vbit8(0);
    for (size_t m = 0; m < kCoordinateBytes; ++m) {
      for (size_t b = 0; b < kBitsPerByte; ++b) {
        block[m][b] = w.x_bits[(kCoordinateBytes - 1 - m) * kBitsPerByte + b];
        block[kCoordinateBytes + m][b] = w.y_bits[(kCoordinateBytes - 1 - m) * kBitsPerByte + b];
      }
    }
    block[kPublicKeyBytes] = lc_.vbit8(kKeccakFirstPad);
    block[kKeccakRateBytes - 1] = lc_.vbit8(kKeccakLastPad);

    Lane state[kKeccakLanesPerRow][kKeccakLanesPerRow];
    for (auto& row : state)
      for (auto& lane : row) lane = lc_.template vbit<kLaneBits>(0);
    for (size_t i = 0; i < kKeccakRateBytes / kLaneBytes; ++i) {
      Lane lane;
      for (size_t b = 0; b < kLaneBytes; ++b)
        for (size_t j = 0; j < kBitsPerByte; ++j)
          lane[b * kBitsPerByte + j] = block[i * kLaneBytes + b][j];
      state[i % kKeccakLanesPerRow][i / kKeccakLanesPerRow] = lane;
    }
    Keccak keccak(lc_);
    keccak.keccak_f_1600(state, w.keccak);

    AddressBits bits;
    for (size_t k = 0; k < kAddressBits; ++k) {
      size_t byte = kAddressOffset + (kAddressBytes - 1 - k / kBitsPerByte);
      size_t lane = byte / kLaneBytes;
      bits[k] = state[lane % kKeccakLanesPerRow][lane / kKeccakLanesPerRow]
                     [(byte % kLaneBytes) * kBitsPerByte + k % kBitsPerByte];
    }
    return bits;
  }

  const Logic& lc_;
  Bits modulus_bits_;
};

}

#endif
