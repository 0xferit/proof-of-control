import { MILLISECONDS_PER_SECOND } from "../protocol";
import { fetchReplies, pollDelayMilliseconds, type RelayReply } from "../relay/client";

type Watch = {
  requestIdHex: string;
  readToken: Uint8Array;
  /** Whether the page that shows the replies is still on screen; polling ends when it is not. */
  isShown: () => boolean;
  onReply: (reply: RelayReply) => Promise<void>;
};

/**
 * Hands each of `fresh` to `onReply` and records in `delivered` the ones it handled. A reply
 * whose handling throws is reported and left out, so the next check fetches and offers it again.
 */
export async function handOver(
  fresh: readonly RelayReply[],
  delivered: Set<string>,
  onReply: Watch["onReply"],
  report: (problem: unknown) => void,
): Promise<void> {
  for (const reply of fresh) {
    try {
      await onReply(reply);
      delivered.add(reply.key);
    } catch (problem) {
      report(problem);
    }
  }
}

/**
 * Checks the request's mailbox now and then, slowing down the longer the page waits and pausing
 * while the tab is hidden. Each reply is handed over until it has been handled once; a check that fails is followed by the next one.
 */
export function watchMailbox({ requestIdHex, readToken, isShown, onReply }: Watch): void {
  const startedAt = Date.now();
  const delivered = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;

  const waitedSeconds = (): number => (Date.now() - startedAt) / MILLISECONDS_PER_SECOND;

  const schedule = (): void => {
    timer = setTimeout(() => void check(), pollDelayMilliseconds(waitedSeconds()));
  };

  const check = async (): Promise<void> => {
    if (checking || !isShown()) {
      return;
    }
    checking = true;
    try {
      if (!document.hidden) {
        const fetched = await fetchReplies(requestIdHex, readToken, delivered);
        await handOver(fetched.ok ? fetched.value : [], delivered, onReply, console.error);
      }
    } finally {
      checking = false;
      schedule();
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && isShown()) {
      clearTimeout(timer);
      void check();
    }
  });
  void check();
}
