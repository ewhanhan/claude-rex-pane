const PAUSE_MS = 1000;

type Input<Report> =
  | { readonly kind: "mouse"; readonly report: Report }
  | { readonly kind: "text"; readonly text: string };

interface InputQueueOptions<Report> {
  readonly canSend: () => boolean;
  readonly onLost: () => void;
  readonly send: (input: Input<Report>) => Promise<void>;
}

/**
 * Sends what the person types, in order and one request at a time. Keys wait
 * here while they can't be sent. Keys that were handed to `send` are never sent
 * again, because Rex may have received them and could run a command twice.
 *
 * When a request fails, a piece of the line may be missing. The queue then
 * discards the rest of what the person is typing, until it can send again and
 * the person has paused. Otherwise a command could run without that piece.
 */
export const createInputQueue = <Report>({
  canSend,
  onLost,
  send,
}: InputQueueOptions<Report>) => {
  let waiting: Input<Report>[] = [];
  let sending = false;
  let isCutOff = false;
  let lastLoss = Number.NEGATIVE_INFINITY;

  const isDiscarding = () =>
    isCutOff || performance.now() - lastLoss < PAUSE_MS;

  const hold = (text: string) => {
    const last = waiting.at(-1);

    waiting =
      last?.kind === "text"
        ? [...waiting.slice(0, -1), { kind: "text", text: last.text + text }]
        : [...waiting, { kind: "text", text }];
  };

  const flush = async () => {
    const [next, ...rest] = waiting;

    if (next === undefined || !canSend()) {
      sending = false;

      return;
    }

    waiting = rest;

    try {
      await send(next);
    } catch {
      waiting = [];
      isCutOff = !canSend();
      lastLoss = performance.now();
      onLost();
    }

    await flush();
  };

  const start = () => {
    if (!sending) {
      sending = true;
      void flush();
    }
  };

  const canPoint = () => canSend() && !isDiscarding();

  return {
    add: (text: string) => {
      if (isDiscarding()) {
        lastLoss = performance.now();

        return;
      }

      hold(text);
      start();
    },
    addMouse: (report: Report) => {
      if (canPoint()) {
        waiting = [...waiting, { kind: "mouse", report }];
        start();
      }
    },
    addPointer: (text: string) => {
      if (canPoint()) {
        hold(text);
        start();
      }
    },
    resume: () => {
      isCutOff = false;
      start();
    },
  };
};
