import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { expect, it } from "vitest";
import { keccak256, personalSignDigest } from "../../src/protocol/evm";
import { addressOfPublicKey, uncompressedPublicKey } from "../support/sign";

const SECRET_KEY = keccak256(utf8ToBytes("wallet-proof zk test key"));
const SIGNED_TEXT =
  "127.0.0.1:38547 wants you to sign in with your Ethereum account:\n" +
  "0x0000000000000000000000000000000000000000\n\nzk test vector";
const SCALAR_BYTES = secp256k1.Point.Fn.BYTES;
const SIGN_OPTIONS = { prehash: false, format: "compact" } as const;

function vectorsText(): string {
  const publicKey = uncompressedPublicKey(SECRET_KEY);
  const digest = personalSignDigest(SIGNED_TEXT);
  const signature = secp256k1.sign(digest, SECRET_KEY, SIGN_OPTIONS);
  const zeroDigestSignature = secp256k1.sign(
    new Uint8Array(SCALAR_BYTES),
    SECRET_KEY,
    SIGN_OPTIONS,
  );
  const vectors = {
    pk_x: publicKey.slice(0, SCALAR_BYTES),
    pk_y: publicKey.slice(SCALAR_BYTES),
    e: digest,
    r: signature.slice(0, SCALAR_BYTES),
    s: signature.slice(SCALAR_BYTES),
    addr: addressOfPublicKey(publicKey),
    zero_r: zeroDigestSignature.slice(0, SCALAR_BYTES),
    zero_s: zeroDigestSignature.slice(SCALAR_BYTES),
  };
  const lines = Object.entries(vectors).map(([name, bytes]) => `${name} ${bytesToHex(bytes)}`);
  return `${lines.join("\n")}\n`;
}

it("zk/test/vectors.txt holds the circuit test's key, address, digest and signatures", async () => {
  await expect(vectorsText()).toMatchFileSnapshot("../../zk/test/vectors.txt");
});
