import { readFileSync } from "node:fs";
import { compactSignature, fromHex, personalSignDigest } from "../../src/protocol";
import { loadZk, ZK_MODULE_URL, type Zk } from "../../src/zk";
import { addressOfKey, signPersonalMessage, uncompressedPublicKey } from "./sign";

let module: Promise<Zk> | undefined;

/** The zero-knowledge module, loaded once per test process. */
export function testZk(): Promise<Zk> {
  module ??= loadZk(readFileSync(ZK_MODULE_URL));
  return module;
}

function bytesOf(hex: string): Uint8Array {
  const bytes = fromHex(hex);
  if (bytes === null) {
    throw new Error(`not hex: ${hex}`);
  }
  return bytes;
}

/** A real proof that the wallet of `privateKeyHex` signed `text` with personal_sign. */
export async function proofOf(privateKeyHex: string, text: string): Promise<Uint8Array> {
  const proof = (await testZk()).prove({
    digest: personalSignDigest(text),
    address: bytesOf(addressOfKey(privateKeyHex)),
    publicKey: uncompressedPublicKey(bytesOf(privateKeyHex)),
    signature: compactSignature(signPersonalMessage(privateKeyHex, text)),
  });
  if (proof === null) {
    throw new Error("the module could not prove the test signature");
  }
  return proof;
}
