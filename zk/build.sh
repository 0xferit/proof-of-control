#!/usr/bin/env bash
# Builds and runs the native tests under zk/test against OpenSSL or zk/crypto, and builds the
# WebAssembly module (Emscripten's em++ on PATH) reproducibly.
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
WASM_MODULE="$ROOT/zk/dist/wallet-proof-zk.wasm"
VECTORS="$ROOT/zk/test/vectors.txt"
OPENSSL_BUILD=openssl
SHIM_BUILD=shim
EMSCRIPTEN_VERSION=7.0.1
WASM_EXPORTS=_zk_alloc,_zk_free,_zk_prove,_zk_verify
WASM_FLAGS=(
  -msimd128 -sSTANDALONE_WASM --no-entry -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB
  -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=16MB "-sEXPORTED_FUNCTIONS=$WASM_EXPORTS"
  "-ffile-prefix-map=$ROOT=."
)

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

circuit_test_of() {
  printf '%s/%s/circuit_test' "$OUT" "$1"
}

run_tests() {
  local dir="$OUT/$1"
  local crypto_test="$dir/crypto_test" circuit_test
  circuit_test=$(circuit_test_of "$1")
  mkdir -p "$dir"
  compile "$crypto_test" "$ROOT/zk/test/crypto_test.cc"
  "$crypto_test"
  compile "$circuit_test" "$ROOT/zk/test/circuit_test.cc" "${CIRCUIT_SOURCES[@]}"
  "$circuit_test" "$VECTORS"
}

mode_native-test() {
  openssl_flags
  run_tests "$OPENSSL_BUILD"
}

SHIM_FLAGS=(-I "$ROOT/zk/crypto" "$ROOT/zk/crypto/shim.cc")

mode_native-shim-test() {
  CRYPTO_FLAGS=("${SHIM_FLAGS[@]}")
  run_tests "$SHIM_BUILD"
}

build_wasm() {
  em++ --version | head -n 1 | grep -qF " $EMSCRIPTEN_VERSION " ||
    { echo "zk/build.sh needs Emscripten $EMSCRIPTEN_VERSION" >&2; exit 1; }
  em++ "${CXXFLAGS[@]}" "${WASM_FLAGS[@]}" "${CIRCUIT_SOURCES[@]}" "${SHIM_FLAGS[@]}" -o "$1"
}

WASM_SCRATCH="$OUT/wasm"
WASM_BUILD="$WASM_SCRATCH/first.wasm"
WASM_REBUILD="$WASM_SCRATCH/second.wasm"

build_reproducible_wasm() {
  mkdir -p "$WASM_SCRATCH"
  rm -f "$WASM_BUILD" "$WASM_REBUILD"
  build_wasm "$WASM_BUILD"
  build_wasm "$WASM_REBUILD"
  cmp "$WASM_BUILD" "$WASM_REBUILD" || { echo "two builds of the module differ" >&2; exit 1; }
}

mode_wasm() {
  build_reproducible_wasm
  mkdir -p "$(dirname "$WASM_MODULE")"
  cp "$WASM_BUILD" "$WASM_MODULE"
}

mode_check() {
  node "$ROOT/scripts/check-vendor.mjs" "$OUT/vendor"
  mode_native-test
  mode_native-shim-test
  build_reproducible_wasm
  cmp "$WASM_BUILD" "$WASM_MODULE" || { echo "zk/dist differs from a fresh build; run zk/build.sh wasm" >&2; exit 1; }
  local wasm_proof="$OUT/wasm-proof.bin"
  node "$ROOT/zk/test/wasm-proof.mjs" "$wasm_proof"
  "$(circuit_test_of "$OPENSSL_BUILD")" "$VECTORS" "$wasm_proof"
}

mode_emscripten-version() {
  echo "$EMSCRIPTEN_VERSION"
}

modes() { declare -F | sed -n 's/^declare -f mode_//p' | paste -sd ' ' -; }

if [[ $# -ne 1 ]] || ! declare -F "mode_$1" >/dev/null; then
  echo "usage: zk/build.sh <mode>; modes: $(modes)" >&2
  exit 2
fi
"mode_$1"
