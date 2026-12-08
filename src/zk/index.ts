import type { ProofVerifier } from "../protocol/types";
import { ADDRESS_BYTES, COMPACT_SIGNATURE_BYTES, SCALAR_BYTES } from "../protocol/wire";

/**
 * The zero-knowledge module (`zk/dist/wallet-proof-zk.wasm`, built from `zk/` by `zk/build.sh wasm`).
 * A proof shows that the key behind `address` signed `digest` without revealing the key or the
 * signature. Callers supply the module's bytes; this file is the only code that calls into it.
 */
export type Zk = {
  /** A proof, or null when the inputs are malformed or do not make a valid statement. */
  prove(input: ProveInput): Uint8Array | null;
  verify(input: VerifyInput): boolean;
};

/** `publicKey` is `x || y` and `signature` is `r || s`, all big-endian. */
export type ProveInput = {
  digest: Uint8Array;
  address: Uint8Array;
  publicKey: Uint8Array;
  signature: Uint8Array;
};

export type VerifyInput = Parameters<ProofVerifier>[0];

export const ZK_MODULE_URL = new URL("../../zk/dist/wallet-proof-zk.wasm", import.meta.url);

const PUBLIC_KEY_BYTES = 2 * SCALAR_BYTES;
const U32_BYTES = Uint32Array.BYTES_PER_ELEMENT;
const POINTER_BYTES = U32_BYTES;
const NULL_POINTER = 0;
const ZK_OK = 0;
const PROOF_ACCEPTED = 1;
const WASI_SUCCESS = 0;
const NANOSECONDS_PER_MILLISECOND = 1_000_000n;
const IOVEC_LENGTH_OFFSET = POINTER_BYTES;
const PROOF_LENGTH_OFFSET = POINTER_BYTES;
const PROVE_OUTPUTS_BYTES = PROOF_LENGTH_OFFSET + U32_BYTES;
const IOVEC_BYTES = IOVEC_LENGTH_OFFSET + U32_BYTES;

type Exports = {
  memory: WebAssembly.Memory;
  _initialize(): void;
  zk_alloc(bytes: number): number;
  zk_free(pointer: number): void;
  zk_prove(
    digest: number,
    address: number,
    publicKey: number,
    signature: number,
    proofOut: number,
    proofLength: number,
  ): number;
  zk_verify(digest: number, address: number, proof: number, proofLength: number): number;
};

function unexpectedImport(name: string): () => never {
  return () => {
    throw new Error(`the zero-knowledge module called ${name}, which it should never need`);
  };
}

/**
 * The WASI calls the module makes: randomness for the proof's blinding, and the clock and
 * standard error writes of Longfellow's logging, which are discarded.
 */
function imports(memory: () => WebAssembly.Memory): WebAssembly.Imports {
  const view = () => new DataView(memory().buffer);
  return {
    env: { emscripten_notify_memory_growth: () => undefined },
    wasi_snapshot_preview1: {
      random_get(pointer: number, length: number) {
        crypto.getRandomValues(new Uint8Array(memory().buffer, pointer, length));
        return WASI_SUCCESS;
      },
      clock_time_get(_clock: number, _precision: bigint, timeOut: number) {
        const now = BigInt(Math.round(performance.now())) * NANOSECONDS_PER_MILLISECOND;
        view().setBigUint64(timeOut, now, true);
        return WASI_SUCCESS;
      },
      fd_write(_fd: number, iovs: number, iovCount: number, writtenOut: number) {
        let written = 0;
        for (let i = 0; i < iovCount; i += 1) {
          written += view().getUint32(iovs + i * IOVEC_BYTES + IOVEC_LENGTH_OFFSET, true);
        }
        view().setUint32(writtenOut, written, true);
        return WASI_SUCCESS;
      },
      fd_close: unexpectedImport("fd_close"),
      fd_seek: unexpectedImport("fd_seek"),
    },
  };
}

function hasLength(bytes: Uint8Array, length: number): boolean {
  return bytes.length === length;
}

function wellFormedProveInput(input: ProveInput): boolean {
  return (
    hasLength(input.digest, SCALAR_BYTES) &&
    hasLength(input.address, ADDRESS_BYTES) &&
    hasLength(input.publicKey, PUBLIC_KEY_BYTES) &&
    hasLength(input.signature, COMPACT_SIGNATURE_BYTES)
  );
}

/** Instantiates the module from its bytes; each call frees everything it allocated. */
export async function loadZk(bytes: Uint8Array): Promise<Zk> {
  let exports: Exports | undefined;
  const memory = () => {
    if (exports === undefined) {
      throw new Error("the zero-knowledge module used memory before it was instantiated");
    }
    return exports.memory;
  };
  const compiled = await WebAssembly.compile(new Uint8Array(bytes));
  const instance = await WebAssembly.instantiate(compiled, imports(memory));
  const module = instance.exports as unknown as Exports;
  exports = module;
  module._initialize();

  function withCopies<T>(inputs: Uint8Array[], use: (pointers: number[]) => T): T {
    const pointers: number[] = [];
    try {
      for (const input of inputs) {
        const pointer = module.zk_alloc(input.length);
        if (pointer === NULL_POINTER) {
          throw new Error("the zero-knowledge module is out of memory");
        }
        pointers.push(pointer);
        new Uint8Array(module.memory.buffer, pointer, input.length).set(input);
      }
      return use(pointers);
    } finally {
      for (const pointer of pointers) {
        module.zk_free(pointer);
      }
    }
  }

  return {
    prove(input) {
      if (!wellFormedProveInput(input)) {
        return null;
      }
      const outputs = new Uint8Array(PROVE_OUTPUTS_BYTES);
      return withCopies(
        [input.digest, input.address, input.publicKey, input.signature, outputs],
        ([
          digest = NULL_POINTER,
          address = NULL_POINTER,
          publicKey = NULL_POINTER,
          signature = NULL_POINTER,
          out = NULL_POINTER,
        ]) => {
          const status = module.zk_prove(
            digest,
            address,
            publicKey,
            signature,
            out,
            out + PROOF_LENGTH_OFFSET,
          );
          if (status !== ZK_OK) {
            return null;
          }
          const view = new DataView(module.memory.buffer);
          const proofPointer = view.getUint32(out, true);
          const proofLength = view.getUint32(out + PROOF_LENGTH_OFFSET, true);
          try {
            return new Uint8Array(module.memory.buffer, proofPointer, proofLength).slice();
          } finally {
            module.zk_free(proofPointer);
          }
        },
      );
    },
    verify(input) {
      if (!hasLength(input.digest, SCALAR_BYTES) || !hasLength(input.address, ADDRESS_BYTES)) {
        return false;
      }
      return withCopies(
        [input.digest, input.address, input.proof],
        ([digest = NULL_POINTER, address = NULL_POINTER, proof = NULL_POINTER]) => {
          return module.zk_verify(digest, address, proof, input.proof.length) === PROOF_ACCEPTED;
        },
      );
    },
  };
}

/** Fetches and loads the module the page ships with; null when either step fails. */
export async function fetchZk(): Promise<Zk | null> {
  try {
    const response = await fetch(ZK_MODULE_URL);
    return response.ok ? await loadZk(new Uint8Array(await response.arrayBuffer())) : null;
  } catch {
    return null;
  }
}
