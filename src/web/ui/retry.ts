const DELAYS = [250, 500, 1000, 2000, 4000];

/**
 * Waits longer after each attempt, but runs at once when the network comes back
 * or the page is shown. Returns a function that cancels the wait.
 */
export const retryLater = (run: () => void, attempt: number) => {
  const pending = new AbortController();
  const { signal } = pending;

  const fire = () => {
    pending.abort();
    run();
  };

  const timer = setTimeout(fire, DELAYS[Math.min(attempt, DELAYS.length - 1)]);

  signal.addEventListener("abort", () => {
    clearTimeout(timer);
  });
  addEventListener("online", fire, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "visible") {
        fire();
      }
    },
    { signal }
  );

  return () => {
    pending.abort();
  };
};
