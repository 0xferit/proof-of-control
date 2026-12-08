#ifndef WALLET_PROOF_ZK_CRYPTO_EVP_H_
#define WALLET_PROOF_ZK_CRYPTO_EVP_H_
#include <cstddef>
#include <cstdint>

constexpr size_t kAesRows = 4;
constexpr size_t kAesColumns = 4;
constexpr size_t kAesBlockBytes = kAesRows * kAesColumns;
constexpr size_t kAes256KeyWords = 8;
constexpr size_t kAes256Rounds = 14;
constexpr size_t kAes256RoundKeyWords = kAesColumns * (kAes256Rounds + 1);

struct EVP_CIPHER {
  int unused;
};
struct EVP_CIPHER_CTX {
  uint32_t round_keys[kAes256RoundKeyWords];
};
struct ENGINE;

const EVP_CIPHER* EVP_aes_256_ecb();
EVP_CIPHER_CTX* EVP_CIPHER_CTX_new();
void EVP_CIPHER_CTX_free(EVP_CIPHER_CTX* ctx);
int EVP_EncryptInit_ex(EVP_CIPHER_CTX* ctx, const EVP_CIPHER* cipher, ENGINE* engine,
                       const uint8_t* key, const uint8_t* iv);
/** Encrypts the whole blocks of `in`; a trailing partial block is dropped, not buffered. */
int EVP_EncryptUpdate(EVP_CIPHER_CTX* ctx, uint8_t* out, int* out_len, const uint8_t* in,
                      int in_len);

#endif
