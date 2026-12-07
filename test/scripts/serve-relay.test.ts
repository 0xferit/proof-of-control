import { describe, expect, it } from "vitest";
import { exportedMailboxClass } from "../../scripts/serve-relay.mjs";

describe("exportedMailboxClass", () => {
  it("finds the one class a bundle exports beside its default handler", () => {
    expect(exportedMailboxClass("var a;\nexport { Mailbox, worker_default as default };\n")).toBe(
      "Mailbox",
    );
  });

  it("refuses a bundle with no class or more than one", () => {
    expect(() => exportedMailboxClass("export { worker_default as default };")).toThrow("none");
    expect(() => exportedMailboxClass("export { A, B, w as default };")).toThrow("A, B");
    expect(() => exportedMailboxClass("no exports at all")).toThrow("none");
  });
});
