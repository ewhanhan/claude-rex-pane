interface AttachmentOptions {
  readonly attach: () => Promise<void>;
  readonly onAttached: () => void;
  readonly onError: (error: Error) => void;
  readonly retry: (run: () => void, attempt: number) => () => void;
}

/**
 * Attaches the page to its session after each connect, and tries again until it
 * works. Rex refuses input on a connection that isn't attached.
 */
export const createAttachment = ({
  attach,
  onAttached,
  onError,
  retry,
}: AttachmentOptions) => {
  let current = 0;
  let isAttached = false;
  let cancelRetry: (() => void) | null = null;

  const run = async (id: number, attempt: number) => {
    try {
      await attach();
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }

      if (id !== current) {
        return;
      }

      if (attempt === 0) {
        onError(error);
      }

      cancelRetry = retry(() => {
        void run(id, attempt + 1);
      }, attempt);

      return;
    }

    if (id === current) {
      isAttached = true;
      onAttached();
    }
  };

  const stop = () => {
    current += 1;
    isAttached = false;
    cancelRetry?.();
    cancelRetry = null;
  };

  return {
    stop,
    isAttached: () => isAttached,
    start: () => {
      stop();
      void run(current, 0);
    },
  };
};
