import { describe, expect, it } from "vitest";
import { cleanText } from "../../src/protocol";

function problemOf(field: "name" | "reason", raw: string): string | undefined {
  const result = cleanText(field, raw);
  return result.ok ? undefined : result.problem.kind;
}

describe("cleanText", () => {
  it("folds accents and typographic punctuation to plain ASCII", () => {
    expect(cleanText("name", "  José’s   Café  ")).toEqual({ ok: true, value: "Jose's Cafe" });
    expect(cleanText("reason", "Price €5 – 50%")).toEqual({
      ok: true,
      value: "Price EUR5 - 50 percent",
    });
  });

  it("returns an already clean value unchanged, which link decoding relies on", () => {
    const clean = cleanText("reason", "Before a payment (invoice 12): thanks!");
    expect(clean.ok && cleanText("reason", clean.value)).toEqual(clean);
  });

  it("refuses other scripts with an example", () => {
    expect(cleanText("name", "Женя")).toEqual({
      ok: false,
      problem: { kind: "other-script", suggestion: "Example: Zhenya." },
    });
  });

  it.each([
    ["web address", "Visit https://bank.example", "web-address"],
    ["bare domain", "bank.com support", "web-address"],
    ["address prefix", "send to 0xAb58 01a7", "looks-like-address"],
    ["spaced 16 hex with digits", "a1b2 c3d4 e5f6 a7b8 c9d0", "looks-like-address"],
    ["no letter", "12345", "no-letter"],
    ["empty", "   ", "empty"],
    ["markup", "<script>alert(1)</script>", "disallowed"],
    ["zero width space", "Al​ice", "disallowed"],
    ["right to left override", "Alice‮", "disallowed"],
  ])("refuses %s", (_label, raw, kind) => {
    expect(problemOf("reason", raw)).toBe(kind);
  });

  it("refuses brackets and colons in a name but allows them in a reason", () => {
    expect(problemOf("name", "Alice (verified)")).toBe("disallowed");
    expect(problemOf("name", "Alice: boss")).toBe("disallowed");
    expect(problemOf("reason", "Alice (verified): boss")).toBeUndefined();
  });

  it("enforces the length limits at their boundary", () => {
    expect(cleanText("name", "a".repeat(40)).ok).toBe(true);
    expect(problemOf("name", "a".repeat(41))).toBe("too-long");
    expect(cleanText("reason", "a".repeat(100)).ok).toBe(true);
    expect(problemOf("reason", "a".repeat(101))).toBe("too-long");
  });
});
