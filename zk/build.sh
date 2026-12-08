#!/usr/bin/env bash
# Builds and runs the native tests under zk/test, against OpenSSL or against zk/crypto.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
LIB="$ROOT/vendor/longfellow-zk/lib"
OUT="${ZK_BUILD_DIR:-$ROOT/.zk-build}"
CXXFLAGS=(-std=c++17 -O3 -Wno-deprecated-declarations -I "$LIB" -I "$ROOT/zk")
TESTS=(crypto_test)

openssl_flags() {
  local prefix=""
  if command -v brew >/dev/null 2>&1; then
    prefix=$(brew --prefix openssl@3 2>/dev/null || true)
  fi
  if [[ -n "$prefix" ]]; then
    CRYPTO_FLAGS=(-I "$prefix/include" -L "$prefix/lib" -lcrypto)
  else
    CRYPTO_FLAGS=(-lcrypto)
  fi
}

run_tests() {
  local label=$1
  mkdir -p "$OUT/$label"
  for test in "${TESTS[@]}"; do
    c++ "${CXXFLAGS[@]}" "$ROOT/zk/test/$test.cc" "${CRYPTO_FLAGS[@]}" -o "$OUT/$label/$test"
    "$OUT/$label/$test"
  done
}

mode_native-test() {
  openssl_flags
  run_tests openssl
}

mode_native-shim-test() {
  CRYPTO_FLAGS=(-I "$ROOT/zk/crypto" "$ROOT/zk/crypto/shim.cc")
  run_tests shim
}

modes() { declare -F | sed -n 's/^declare -f mode_//p' | paste -sd ' ' -; }

if [[ $# -ne 1 ]] || ! declare -F "mode_$1" >/dev/null; then
  echo "usage: zk/build.sh <mode>; modes: $(modes)" >&2
  exit 2
fi
"mode_$1"
