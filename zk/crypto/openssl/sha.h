#ifndef WALLET_PROOF_ZK_CRYPTO_SHA_H_
#define WALLET_PROOF_ZK_CRYPTO_SHA_H_
#include <cstddef>
#include <cstdint>

constexpr size_t kSha256BlockBytes = 64;
constexpr size_t kSha256StateWords = 8;

struct SHA256_CTX {
  uint32_t h[kSha256StateWords];
  uint8_t buffer[kSha256BlockBytes];
  uint64_t length;
  size_t used;
};

int SHA256_Init(SHA256_CTX* ctx);
int SHA256_Update(SHA256_CTX* ctx, const void* data, size_t n);
int SHA256_Final(uint8_t* digest, SHA256_CTX* ctx);

#endif
