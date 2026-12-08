import { MILLISECONDS_PER_SECOND } from "../protocol";
import { fetchReplies, pollDelayMilliseconds, type RelayReply } from "../relay/client";

type Watch = {
  requestIdHex: string;
  readToken: Uint8Array;
  /** Whether the page that shows the replies is still on screen; polling ends when it is not. */
  isShown: () => boolean;
  onReplies: (fresh: RelayReply[]) => Promise<void>;
};

/**
 * Checks the request's mailbox now and then, slowing down the longer the page waits and pausing
 * while the tab is hidden. Each reply is handed over once; a check that fails is followed by the next one.
 */
export function watchMailbox({ requestIdHex, readToken, isShown, onReplies }: Watch): void {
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
        const fresh = fetched.ok ? fetched.value : [];
        for (const reply of fresh) {
          delivered.add(reply.key);
        }
        if (fresh.length > 0) {
          await onReplies(fresh);
        }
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
