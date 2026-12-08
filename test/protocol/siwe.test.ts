import { describe, expect, it } from "vitest";
import {
  type Challenge,
  fromHex,
  KEY_BYTES,
  messageSample,
  messageToSign,
  recoverAddress,
} from "../../src/protocol";
import { must, SITE } from "../support/fixtures";
import { GOLDEN } from "./vectors";

const challenge: Challenge = {
  createdAt: GOLDEN.createdAt,
  lifetime: 2,
  verifierKey: new Uint8Array(KEY_BYTES),
  requestId: must(fromHex("00112233445566778899aabbccddeeff")),
  expected: GOLDEN.address,
  name: "Alice's Bakery",
  reason: "Before a payment",
};

describe("messageToSign", () => {
  it("produces the golden text byte for byte", () => {
    const text = messageToSign(challenge, { address: GOLDEN.address, chainId: 1 }, SITE);
    expect(text).toBe(GOLDEN.message);
  });

  it("is the text the golden key signed", () => {
    const signature = must(fromHex(GOLDEN.signature));
    expect(recoverAddress(GOLDEN.message, signature)).toEqual({ ok: true, value: GOLDEN.address });
  });

  it("takes host, origin and chain from the page and wallet, so a copy on another site signs different text", () => {
    const here = messageToSign(challenge, { address: GOLDEN.address, chainId: 1 }, SITE);
    const there = messageToSign(
      challenge,
      { address: GOLDEN.address, chainId: 1 },
      { host: "evil.example", origin: "https://evil.example" },
    );
    const otherChain = messageToSign(challenge, { address: GOLDEN.address, chainId: 10 }, SITE);
    expect(there).not.toBe(here);
    expect(otherChain).not.toBe(here);
    expect(there).toContain("evil.example wants you to sign in");
    expect(otherChain).toContain("Chain ID: 10");
  });
});

describe("messageSample", () => {
  it("is the signed text with a placeholder standing where the address will be", () => {
    const placeholder = "(their wallet's address)";
    expect(messageSample(challenge, { address: placeholder, chainId: 1 }, SITE)).toBe(
      GOLDEN.message.replace(GOLDEN.address, placeholder),
    );
  });
});
