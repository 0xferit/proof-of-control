import { describe, expect, it } from "vitest";
import {
  decodeBase58,
  decodeLink,
  encodeBase58,
  encodeLink,
  extractCode,
  fromHex,
  type Link,
} from "../../src/protocol";
import { keccak256 } from "../../src/protocol/evm";
import { CHECKSUM_BYTES } from "../../src/protocol/links";
import { must, newRequest } from "../support/fixtures";

function rechecksummed(bytes: Uint8Array): string {
  const unsigned = bytes.slice(0, bytes.length - CHECKSUM_BYTES);
  const joined = new Uint8Array(unsigned.length + CHECKSUM_BYTES);
  joined.set(unsigned);
  joined.set(keccak256(unsigned).slice(0, CHECKSUM_BYTES), unsigned.length);
  return encodeBase58(joined);
}

function allLinks(): Link[] {
  const { challenge, secret } = newRequest();
  return [
    { type: "challenge", challenge },
    { type: "private", challenge, secret },
    { type: "answer", requestId: challenge.requestId, envelope: must(fromHex("0a0b0c0d0e")) },
  ];
}

describe("links", () => {
  it.each(allLinks())("round trips a $type link and stays under the code limit", (link) => {
    const code = encodeLink(link);
    expect(code.length).toBeLessThanOrEqual(600);
    expect(decodeLink(code)).toEqual({ ok: true, value: link });
  });

  it("round trips a request in open mode with no expected wallet", () => {
    const { challenge } = newRequest({ expected: null });
    const code = encodeLink({ type: "challenge", challenge });
    expect(decodeLink(code)).toEqual({ ok: true, value: { type: "challenge", challenge } });
  });

  it("calls any single changed character damaged", () => {
    const code = encodeLink({ type: "challenge", challenge: newRequest().challenge });
    for (const index of [0, 1, 7, Math.floor(code.length / 2), code.length - 1]) {
      const original = code.charAt(index);
      const replacement = original === "2" ? "3" : "2";
      const changed = code.slice(0, index) + replacement + code.slice(index + 1);
      expect(decodeLink(changed)).toEqual({ ok: false, problem: "damaged" });
    }
  });

  it("calls a truncated or padded code damaged and an overlong one too long", () => {
    const code = encodeLink({ type: "challenge", challenge: newRequest().challenge });
    expect(decodeLink(code.slice(0, -3))).toEqual({ ok: false, problem: "damaged" });
    expect(decodeLink(`${code}2`)).toEqual({ ok: false, problem: "damaged" });
    expect(decodeLink("2".repeat(601))).toEqual({ ok: false, problem: "too-long" });
    expect(decodeLink("")).toEqual({ ok: false, problem: "damaged" });
  });

  it("reports a newer version only when the checksum is valid", () => {
    const code = encodeLink({ type: "challenge", challenge: newRequest().challenge });
    const bytes = must(decodeBase58(code));
    bytes[0] = 2;
    expect(decodeLink(rechecksummed(bytes))).toEqual({ ok: false, problem: "newer-version" });
    expect(decodeLink(encodeBase58(bytes))).toEqual({ ok: false, problem: "damaged" });
  });

  it("rejects text that cleanText would change, so a hand made link cannot smuggle markup", () => {
    const { challenge } = newRequest();
    for (const name of ["Café", "<b>Alice</b>", "Alice‮"]) {
      const code = encodeLink({ type: "challenge", challenge: { ...challenge, name } });
      expect(decodeLink(code)).toEqual({ ok: false, problem: "damaged" });
    }
  });

  it("rejects a private link whose secret does not match its challenge", () => {
    const first = newRequest();
    const second = newRequest();
    const code = encodeLink({ type: "private", challenge: first.challenge, secret: second.secret });
    expect(decodeLink(code)).toEqual({ ok: false, problem: "damaged" });
  });
});

describe("extractCode", () => {
  const code = encodeLink({ type: "challenge", challenge: newRequest().challenge });

  it.each([
    ["a full link", `https://proof.example/sign#${code}`],
    ["a bare code", code],
    ["a link followed by punctuation", `https://proof.example/sign#${code}.`],
    ["a link inside a message", `Please open https://proof.example/sign#${code} today, thanks!`],
    ["a link with a trailing newline", `https://proof.example/sign#${code}\n`],
    ["a bare code wrapped across lines", `${code.slice(0, 40)}\n${code.slice(40)}`],
    [
      "a full link wrapped across lines",
      `https://proof.example/sign#${code.slice(0, 40)}\n${code.slice(40, 90)}\n${code.slice(90)}`,
    ],
    [
      "a wrapped link followed by more words",
      `Open https://proof.example/sign#${code.slice(0, 50)}\n${code.slice(50)} thanks, see you`,
    ],
  ])("finds the code in %s", (_label, pasted) => {
    expect(extractCode(pasted)).toBe(code);
  });

  it("returns null for text with no code", () => {
    expect(extractCode("hello there")).toBeNull();
    expect(extractCode("https://proof.example/sign#")).toBeNull();
    expect(extractCode("")).toBeNull();
  });
});
