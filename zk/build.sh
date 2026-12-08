#!/usr/bin/env bash
# Builds and runs the native tests under zk/test, against OpenSSL or against zk/crypto.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
LIB="$ROOT/vendor/longfellow-zk/lib"
OUT="${ZK_BUILD_DIR:-$ROOT/.zk-build}"
CXXFLAGS=(-std=c++17 -O3 -Wno-deprecated-declarations -I "$LIB" -I "$ROOT/zk")
LONGFELLOW_SOURCES=(
  algebra/crt.cc algebra/nat.cc ec/p256k1.cc util/crypto.cc util/log.cc
  circuits/tests/sha3/sha3_reference.cc circuits/tests/sha3/sha3_round_constants.cc
  circuits/tests/sha3/sha3_witness.cc
)
CIRCUIT_SOURCES=("$ROOT/zk/api.cc" "${LONGFELLOW_SOURCES[@]/#/$LIB/}")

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

compile() {
  local binary=$1
  shift
  c++ "${CXXFLAGS[@]}" "$@" "${CRYPTO_FLAGS[@]}" -o "$binary"
}

run_tests() {
  local dir="$OUT/$1"
  local crypto_test="$dir/crypto_test" circuit_test="$dir/circuit_test"
  mkdir -p "$dir"
  compile "$crypto_test" "$ROOT/zk/test/crypto_test.cc"
  "$crypto_test"
  compile "$circuit_test" "$ROOT/zk/test/circuit_test.cc" "${CIRCUIT_SOURCES[@]}"
  "$circuit_test" "$ROOT/zk/test/vectors.txt"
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
