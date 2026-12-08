#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

#include "openssl/evp.h"
#include "openssl/rand.h"
#include "openssl/sha.h"

namespace {

int failures = 0;

std::string hex(const uint8_t* bytes, size_t n) {
  std::string out;
  char pair[3];
  for (size_t i = 0; i < n; ++i) {
    std::snprintf(pair, sizeof(pair), "%02x", bytes[i]);
    out += pair;
  }
  return out;
}

void expect(const char* name, const std::string& actual, const char* expected) {
  if (actual != expected) {
    std::printf("FAIL %s: got %s, want %s\n", name, actual.c_str(), expected);
    ++failures;
  } else {
    std::printf("ok   %s\n", name);
  }
}

std::string sha256_of(const uint8_t* data, size_t n, size_t repeats) {
  SHA256_CTX ctx;
  uint8_t digest[32];
  SHA256_Init(&ctx);
  for (size_t i = 0; i < repeats; ++i) SHA256_Update(&ctx, data, n);
  SHA256_Final(digest, &ctx);
  return hex(digest, sizeof(digest));
}

}

int main() {
  const uint8_t abc[] = {'a', 'b', 'c'};
  expect("sha256 abc", sha256_of(abc, sizeof(abc), 1),
         "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  uint8_t thousand_a[1000];
  std::memset(thousand_a, 'a', sizeof(thousand_a));
  expect("sha256 one million a", sha256_of(thousand_a, sizeof(thousand_a), 1000),
         "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");

  uint8_t key[32], plaintext[16], ciphertext[16];
  for (size_t i = 0; i < sizeof(key); ++i) key[i] = uint8_t(i);
  for (size_t i = 0; i < sizeof(plaintext); ++i) plaintext[i] = uint8_t(i * 0x11);
  EVP_CIPHER_CTX* ctx = EVP_CIPHER_CTX_new();
  EVP_EncryptInit_ex(ctx, EVP_aes_256_ecb(), nullptr, key, nullptr);
  int written = 0;
  EVP_EncryptUpdate(ctx, ciphertext, &written, plaintext, sizeof(plaintext));
  int refused_written = 0;
  const bool refused = EVP_EncryptUpdate(ctx, ciphertext, &refused_written, plaintext, -1) == 0;
  EVP_CIPHER_CTX_free(ctx);
  expect("aes256 fips197 c.3", hex(ciphertext, sizeof(ciphertext)),
         "8ea2b7ca516745bfeafc49904b496089");
  expect("aes256 negative length", refused ? "refused" : "accepted", "refused");

  // 300 random bytes hold about one zero byte on average. The test reads 16 or more as bytes
  // left unset; a real fill reaches that with probability below 1e-12.
  constexpr size_t kMostExpectedZeros = 15;
  uint8_t random[300] = {};
  bool filled = RAND_bytes(random, sizeof(random)) == 1;
  size_t zeros = 0;
  for (uint8_t byte : random) zeros += byte == 0 ? 1 : 0;
  expect("rand bytes", filled && zeros <= kMostExpectedZeros ? "filled" : "unset", "filled");

  return failures == 0 ? 0 : 1;
}
