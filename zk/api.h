#ifndef WALLET_PROOF_ZK_API_H_
#define WALLET_PROOF_ZK_API_H_

#include <cstdint>

// Digest 32 bytes, address 20, public key x || y and signature r || s 64 each, big-endian; both
// calls refuse a digest at or above the secp256k1 order. On ZK_OK the caller frees *proof_out
// with zk_free, and on any other status neither output is written. zk_verify returns 1 or 0.
extern "C" {

enum ZkStatus : int32_t { ZK_OK = 0, ZK_BAD_INPUT = 1, ZK_PROVE_FAILED = 2 };

uint8_t* zk_alloc(uint32_t bytes);
void zk_free(uint8_t* pointer);

int32_t zk_prove(const uint8_t* digest, const uint8_t* address, const uint8_t* public_key,
                 const uint8_t* signature, uint8_t** proof_out, uint32_t* proof_len);

int32_t zk_verify(const uint8_t* digest, const uint8_t* address, const uint8_t* proof,
                  uint32_t proof_len);
}

#endif
