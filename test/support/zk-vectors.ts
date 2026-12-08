import { readFileSync } from "node:fs";
import { hexToBytes } from "@noble/hashes/utils.js";
import type { ProveInput } from "../../src/zk";

/** The circuit's test vectors (`zk/test/vectors.txt`, pinned by test/zk/vectors.test.ts). */
export type ZkVectors = { input: ProveInput; zeroDigestSignature: Uint8Array };

const VECTORS_URL = new URL("../../zk/test/vectors.txt", import.meta.url);

export function readZkVectors(): ZkVectors {
  const text = readFileSync(VECTORS_URL, "utf8");
  const fields = new Map(
    text
      .trim()
      .split("\n")
      .map((line) => line.split(" "))
      .map(([name, hex]) => [name ?? "", hexToBytes(hex ?? "")] as const),
  );
  const field = (name: string): Uint8Array => {
    const value = fields.get(name);
    if (value === undefined) {
      throw new Error(`${VECTORS_URL.pathname} has no ${name}`);
    }
    return value;
  };
  return {
    input: {
      digest: field("e"),
      address: field("addr"),
      publicKey: new Uint8Array([...field("pk_x"), ...field("pk_y")]),
      signature: new Uint8Array([...field("r"), ...field("s")]),
    },
    zeroDigestSignature: new Uint8Array([...field("zero_r"), ...field("zero_s")]),
  };
}
