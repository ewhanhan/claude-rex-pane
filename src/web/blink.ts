const BLINK_MS = 500;
const HIDDEN = "cursor-hidden";

export const blinkCursor = (container: HTMLElement) => {
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }

    container.classList.remove(HIDDEN);
  };

  const start = () => {
    stop();
    timer = setInterval(() => {
      container.classList.toggle(HIDDEN);
    }, BLINK_MS);
  };

  container.addEventListener("focusin", start);
  container.addEventListener("focusout", stop);
  container.addEventListener("keydown", start, true);

  return stop;
};
