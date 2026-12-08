// The OpenSSL calls Longfellow makes, for builds without OpenSSL: SHA-256 per FIPS 180-4
// (https://csrc.nist.gov/pubs/fips/180-4/upd1/final), AES-256 encryption per FIPS 197
// (https://csrc.nist.gov/pubs/fips/197/final) and RAND_bytes from getentropy.
#include <climits>
#include <cstddef>
#include <cstring>

#include <sys/random.h>
#include <unistd.h>

#include "openssl/evp.h"
#include "openssl/rand.h"
#include "openssl/sha.h"

namespace {

constexpr size_t kSha256Rounds = 64;
constexpr size_t kSha256LengthBytes = sizeof(SHA256_CTX::length);
constexpr size_t kSha256PaddingEnd = kSha256BlockBytes - kSha256LengthBytes;
constexpr size_t kWordBytes = sizeof(uint32_t);
constexpr size_t kBitsPerByte = CHAR_BIT;
constexpr int kWordBits = int(kWordBytes * kBitsPerByte);
constexpr uint32_t kByteMask = (1u << kBitsPerByte) - 1;
enum WorkingVariable { kA, kB, kC, kD, kE, kF, kG, kH };
constexpr uint8_t kSha256PadByte = 0x80;
constexpr size_t kMessageWords = kSha256BlockBytes / kWordBytes;

constexpr uint32_t kSha256Constants[kSha256Rounds] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
    0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
    0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
    0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
    0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
    0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
    0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
    0xc67178f2};
constexpr uint32_t kSha256Initial[kSha256StateWords] = {
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};

constexpr size_t kSboxSize = size_t(1) << kBitsPerByte;
constexpr uint8_t kAesReductionLowTerms = 0x1b;
constexpr uint8_t kAesHighBit = 0x80;
constexpr uint8_t kSboxAffineConstant = 0x63;
constexpr int kSboxAffineRotations = 4;
constexpr uint8_t kMixColumnRow[kAesColumns] = {2, 3, 1, 1};
constexpr size_t kMaxEntropyChunk = 256;

uint32_t rotr(uint32_t x, int n) { return (x >> n) | (x << (kWordBits - n)); }

uint32_t load_be32(const uint8_t* bytes) {
  uint32_t word = 0;
  for (size_t i = 0; i < kWordBytes; ++i) word = (word << kBitsPerByte) | bytes[i];
  return word;
}

// The four functions of FIPS 180-4 section 4.1.2, with the rotation and shift amounts it fixes.
uint32_t small_sigma0(uint32_t x) { return rotr(x, 7) ^ rotr(x, 18) ^ (x >> 3); }
uint32_t small_sigma1(uint32_t x) { return rotr(x, 17) ^ rotr(x, 19) ^ (x >> 10); }
uint32_t big_sigma0(uint32_t x) { return rotr(x, 2) ^ rotr(x, 13) ^ rotr(x, 22); }
uint32_t big_sigma1(uint32_t x) { return rotr(x, 6) ^ rotr(x, 11) ^ rotr(x, 25); }

void compress(SHA256_CTX* ctx, const uint8_t block[kSha256BlockBytes]) {
  uint32_t w[kSha256Rounds];
  for (size_t i = 0; i < kMessageWords; ++i) w[i] = load_be32(block + kWordBytes * i);
  for (size_t i = kMessageWords; i < kSha256Rounds; ++i)
    w[i] = small_sigma1(w[i - 2]) + w[i - 7] + small_sigma0(w[i - 15]) + w[i - kMessageWords];
  uint32_t v[kSha256StateWords];
  std::memcpy(v, ctx->h, sizeof(v));
  for (size_t i = 0; i < kSha256Rounds; ++i) {
    const uint32_t a = v[kA], b = v[kB], c = v[kC], e = v[kE], f = v[kF], g = v[kG], h = v[kH];
    uint32_t t1 = h + big_sigma1(e) + ((e & f) ^ (~e & g)) + kSha256Constants[i] + w[i];
    uint32_t t2 = big_sigma0(a) + ((a & b) ^ (a & c) ^ (b & c));
    std::memmove(v + 1, v, (kSha256StateWords - 1) * sizeof(uint32_t));
    v[kE] += t1;
    v[kA] = t1 + t2;
  }
  for (size_t i = 0; i < kSha256StateWords; ++i) ctx->h[i] += v[i];
}

uint8_t gf_mul(uint8_t a, uint8_t b) {
  uint8_t product = 0;
  while (b) {
    if (b & 1) product ^= a;
    a = uint8_t((a << 1) ^ ((a & kAesHighBit) ? kAesReductionLowTerms : 0));
    b >>= 1;
  }
  return product;
}

struct Sbox {
  uint8_t table[kSboxSize];
  Sbox() {
    for (size_t x = 0; x < kSboxSize; ++x) {
      uint8_t inverse = 0;
      for (size_t y = 1; y < kSboxSize && x != 0; ++y) {
        if (gf_mul(uint8_t(x), uint8_t(y)) == 1) {
          inverse = uint8_t(y);
          break;
        }
      }
      uint8_t s = inverse;
      for (int r = 1; r <= kSboxAffineRotations; ++r)
        s ^= uint8_t((inverse << r) | (inverse >> (kBitsPerByte - r)));
      table[x] = s ^ kSboxAffineConstant;
    }
  }
};
const Sbox kSbox;

uint32_t sub_word(uint32_t w) {
  uint32_t out = 0;
  for (size_t i = 0; i < kWordBytes; ++i)
    out |= uint32_t(kSbox.table[(w >> (kBitsPerByte * i)) & kByteMask]) << (kBitsPerByte * i);
  return out;
}

void encrypt_block(const uint32_t rk[kAes256RoundKeyWords], const uint8_t in[kAesBlockBytes],
                   uint8_t out[kAesBlockBytes]) {
  uint8_t s[kAesBlockBytes];
  auto at = [](size_t column, size_t row) { return kAesRows * column + row; };
  auto add_round_key = [&](size_t round) {
    for (size_t c = 0; c < kAesColumns; ++c)
      for (size_t r = 0; r < kAesRows; ++r)
        s[at(c, r)] ^= uint8_t(rk[kAesColumns * round + c] >> (kBitsPerByte * (kAesRows - 1 - r)));
  };
  std::memcpy(s, in, kAesBlockBytes);
  add_round_key(0);
  for (size_t round = 1; round <= kAes256Rounds; ++round) {
    for (auto& byte : s) byte = kSbox.table[byte];
    uint8_t shifted[kAesBlockBytes];
    for (size_t c = 0; c < kAesColumns; ++c)
      for (size_t r = 0; r < kAesRows; ++r) shifted[at(c, r)] = s[at((c + r) % kAesColumns, r)];
    std::memcpy(s, shifted, kAesBlockBytes);
    if (round != kAes256Rounds) {
      for (size_t c = 0; c < kAesColumns; ++c) {
        uint8_t column[kAesRows];
        std::memcpy(column, s + at(c, 0), kAesRows);
        for (size_t r = 0; r < kAesRows; ++r) {
          uint8_t mixed = 0;
          for (size_t k = 0; k < kAesRows; ++k)
            mixed ^= gf_mul(column[k], kMixColumnRow[(k + kAesRows - r) % kAesRows]);
          s[at(c, r)] = mixed;
        }
      }
    }
    add_round_key(round);
  }
  std::memcpy(out, s, kAesBlockBytes);
}

}

int SHA256_Init(SHA256_CTX* ctx) {
  std::memcpy(ctx->h, kSha256Initial, sizeof(kSha256Initial));
  ctx->length = 0;
  ctx->used = 0;
  return 1;
}

int SHA256_Update(SHA256_CTX* ctx, const void* data, size_t n) {
  const uint8_t* bytes = static_cast<const uint8_t*>(data);
  ctx->length += uint64_t(n) * kBitsPerByte;
  while (n > 0) {
    const size_t space = kSha256BlockBytes - ctx->used;
    const size_t take = space < n ? space : n;
    std::memcpy(ctx->buffer + ctx->used, bytes, take);
    ctx->used += take;
    bytes += take;
    n -= take;
    if (ctx->used == kSha256BlockBytes) {
      compress(ctx, ctx->buffer);
      ctx->used = 0;
    }
  }
  return 1;
}

int SHA256_Final(uint8_t* digest, SHA256_CTX* ctx) {
  uint64_t length = ctx->length;
  const uint8_t pad = kSha256PadByte, zero = 0;
  SHA256_Update(ctx, &pad, 1);
  while (ctx->used != kSha256PaddingEnd) SHA256_Update(ctx, &zero, 1);
  uint8_t length_bytes[kSha256LengthBytes];
  for (size_t i = 0; i < kSha256LengthBytes; ++i)
    length_bytes[i] = uint8_t(length >> (kBitsPerByte * (kSha256LengthBytes - 1 - i)));
  SHA256_Update(ctx, length_bytes, kSha256LengthBytes);
  for (size_t i = 0; i < kSha256StateWords; ++i)
    for (size_t j = 0; j < kWordBytes; ++j)
      digest[kWordBytes * i + j] = uint8_t(ctx->h[i] >> (kBitsPerByte * (kWordBytes - 1 - j)));
  return 1;
}

const EVP_CIPHER* EVP_aes_256_ecb() {
  static const EVP_CIPHER cipher{0};
  return &cipher;
}

EVP_CIPHER_CTX* EVP_CIPHER_CTX_new() { return new EVP_CIPHER_CTX(); }
void EVP_CIPHER_CTX_free(EVP_CIPHER_CTX* ctx) { delete ctx; }

int EVP_EncryptInit_ex(EVP_CIPHER_CTX* ctx, const EVP_CIPHER*, ENGINE*, const uint8_t* key,
                       const uint8_t*) {
  uint32_t* w = ctx->round_keys;
  for (size_t i = 0; i < kAes256KeyWords; ++i) w[i] = load_be32(key + kWordBytes * i);
  uint8_t rcon = 1;
  for (size_t i = kAes256KeyWords; i < kAes256RoundKeyWords; ++i) {
    uint32_t temp = w[i - 1];
    if (i % kAes256KeyWords == 0) {
      temp = sub_word((temp << kBitsPerByte) | (temp >> (kWordBits - kBitsPerByte))) ^
             (uint32_t(rcon) << (kWordBits - kBitsPerByte));
      rcon = gf_mul(rcon, 2);
    } else if (i % kAes256KeyWords == kAesColumns) {
      temp = sub_word(temp);
    }
    w[i] = w[i - kAes256KeyWords] ^ temp;
  }
  return 1;
}

int EVP_EncryptUpdate(EVP_CIPHER_CTX* ctx, uint8_t* out, int* out_len, const uint8_t* in,
                      int in_len) {
  if (in_len < 0) return 0;
  const size_t length = size_t(in_len);
  const size_t whole_blocks = length - length % kAesBlockBytes;
  for (size_t offset = 0; offset < whole_blocks; offset += kAesBlockBytes)
    encrypt_block(ctx->round_keys, in + offset, out + offset);
  *out_len = int(whole_blocks);
  return 1;
}

int RAND_bytes(uint8_t* out, size_t n) {
  while (n > 0) {
    size_t take = n < kMaxEntropyChunk ? n : kMaxEntropyChunk;
    if (getentropy(out, take) != 0) return 0;
    out += take;
    n -= take;
  }
  return 1;
}
