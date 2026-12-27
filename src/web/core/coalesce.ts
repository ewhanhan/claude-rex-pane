/**
 * Returns a function that runs `run`, one run at a time. Any number of calls
 * during a run lead to one more run after it, so the last run always starts
 * after the last call.
 */
export const coalesce = (run: () => Promise<void>) => {
  let isRunning = false;
  let isStale = false;

  const runWhileStale = async (): Promise<void> => {
    if (!isStale) {
      isRunning = false;

      return;
    }

    isStale = false;
    await run();
    await runWhileStale();
  };

  return () => {
    isStale = true;

    if (!isRunning) {
      isRunning = true;
      void runWhileStale();
    }
  };
};
