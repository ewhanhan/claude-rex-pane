const PAUSE_MS = 1000;

interface InputQueueOptions {
  readonly canSend: () => boolean;
  readonly onLost: () => void;
  readonly send: (data: string) => Promise<void>;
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
export const createInputQueue = ({
  canSend,
  onLost,
  send,
}: InputQueueOptions) => {
  let buffered = "";
  let sending = false;
  let isCutOff = false;
  let lastLoss = Number.NEGATIVE_INFINITY;

  const isDiscarding = () =>
    isCutOff || performance.now() - lastLoss < PAUSE_MS;

  const flush = async () => {
    if (buffered === "" || !canSend()) {
      sending = false;

      return;
    }

    const data = buffered;
    buffered = "";

    try {
      await send(data);
    } catch {
      buffered = "";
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

  return {
    add: (data: string) => {
      if (isDiscarding()) {
        lastLoss = performance.now();

        return;
      }

      buffered += data;
      start();
    },
    addPointer: (data: string) => {
      if (canSend() && !isDiscarding()) {
        buffered += data;
        start();
      }
    },
    resume: () => {
      isCutOff = false;
      start();
    },
  };
};
