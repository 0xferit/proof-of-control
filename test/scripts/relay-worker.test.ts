import { describe, expect, it } from "vitest";
import { exportedMailboxClassName } from "../../scripts/relay-worker.mjs";

describe("exportedMailboxClassName", () => {
  it("finds the one class a bundle exports beside its default handler", () => {
    expect(
      exportedMailboxClassName("var a;\nexport { Mailbox, worker_default as default };\n"),
    ).toBe("Mailbox");
  });

  it("refuses a bundle with no class or more than one", () => {
    expect(() => exportedMailboxClassName("export { worker_default as default };")).toThrow("none");
    expect(() => exportedMailboxClassName("export { A, B, w as default };")).toThrow("A, B");
    expect(() => exportedMailboxClassName("no exports at all")).toThrow("none");
  });
});
