import { describe, expect, it } from "vitest";
import { parseHeaders } from "../../scripts/headers.ts";

describe("parseHeaders", () => {
  it("reads the headers of the all-paths rule", () => {
    const rules = "/*\n  X-Frame: none\n  Referrer-Policy: no-referrer\n";
    expect(parseHeaders(rules)).toEqual({ "X-Frame": "none", "Referrer-Policy": "no-referrer" });
  });

  it("refuses a rule for any other path, which preview could not scope", () => {
    expect(() => parseHeaders("/*\n  A: b\n/api/*\n  C: d\n")).toThrow("/api/*");
  });

  it("refuses a header that belongs to no rule", () => {
    expect(() => parseHeaders("  A: b\n/*\n  C: d\n")).toThrow("A: b");
  });
});
