import { describe, expect, it } from "vitest";
import type { RelayReply } from "../../src/relay/client";
import { handOver } from "../../src/ui/mailbox-watch";

const reply = (key: string): RelayReply => ({ key, sealed: new Uint8Array(), receivedAt: 0 });

describe("handOver", () => {
  it("records a reply as delivered only once its handler has returned, and carries on after a throw", async () => {
    const delivered = new Set<string>();
    const handled: string[] = [];
    let failing = true;
    const onReply = async ({ key }: RelayReply): Promise<void> => {
      if (key === "bad" && failing) {
        throw new Error("could not show the verdict");
      }
      handled.push(key);
    };
    const problems: unknown[] = [];
    const report = (problem: unknown) => problems.push(problem);

    await handOver([reply("bad"), reply("good")], delivered, onReply, report);
    expect(handled).toEqual(["good"]);
    expect([...delivered]).toEqual(["good"]);
    expect(problems).toHaveLength(1);

    failing = false;
    await handOver([reply("bad")], delivered, onReply, report);
    expect(handled).toEqual(["good", "bad"]);
    expect([...delivered]).toEqual(["good", "bad"]);
  });
});
