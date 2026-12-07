import { describe, expect, it } from "vitest";
import { POLL_SCHEDULE } from "../../src/protocol/policy";
import { pollDelaySeconds } from "../../src/relay/client";

describe("pollDelaySeconds", () => {
  it("slows down exactly when the waiting page passes each step of the schedule", () => {
    const [first, second, third] = POLL_SCHEDULE;
    expect(pollDelaySeconds(0)).toBe(first.everySeconds);
    expect(pollDelaySeconds(second.afterSeconds - 1)).toBe(first.everySeconds);
    expect(pollDelaySeconds(second.afterSeconds)).toBe(second.everySeconds);
    expect(pollDelaySeconds(third.afterSeconds - 1)).toBe(second.everySeconds);
    expect(pollDelaySeconds(third.afterSeconds)).toBe(third.everySeconds);
  });
});
