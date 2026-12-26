import { RexError } from "../rex.ts";

/**
 * Sends what the person types, in order and one request at a time. It keeps
 * keys only if they never left the page. Rex may have received the others, and
 * sending those again could run a command twice.
 */
export const createInputQueue = (send: (data: string) => Promise<void>) => {
  let buffered = "";
  let sending = false;

  const flush = async () => {
    const data = buffered;
    buffered = "";

    if (data === "") {
      sending = false;

      return;
    }

    try {
      await send(data);
    } catch (error) {
      if (error instanceof RexError && error.code === "disconnected") {
        buffered = data + buffered;
        sending = false;

        return;
      }
    }

    await flush();
  };

  const resume = () => {
    if (!sending) {
      sending = true;
      void flush();
    }
  };

  return {
    add: (data: string) => {
      buffered += data;
      resume();
    },
    resume,
  };
};
