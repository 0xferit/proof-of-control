import { MILLISECONDS_PER_SECOND } from "../protocol";
import { fetchAnswers, pollDelayMilliseconds, type RelayAnswer } from "../relay/client";

type Watch = {
  requestIdHex: string;
  readToken: Uint8Array;
  /** Whether the page that shows the answers is still on screen; polling ends when it is not. */
  isShown: () => boolean;
  onAnswers: (fresh: RelayAnswer[]) => Promise<void>;
};

/**
 * Checks the request's mailbox now and then, slowing down the longer the page waits and pausing
 * while the tab is hidden. Each answer is handed over once; a check that fails is followed by the next one.
 */
export function watchMailbox({ requestIdHex, readToken, isShown, onAnswers }: Watch): void {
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
        const listed = await fetchAnswers(requestIdHex, readToken);
        const fresh = listed.ok ? listed.value.filter((answer) => !delivered.has(answer.key)) : [];
        for (const answer of fresh) {
          delivered.add(answer.key);
        }
        if (fresh.length > 0) {
          await onAnswers(fresh);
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
