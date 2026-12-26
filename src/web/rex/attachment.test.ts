import { describe, expect, it } from "vite-plus/test";

import { createAttachment } from "./attachment.ts";

const settled = async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setTimeout(() => {
    resolve(null);
  }, 0);
  await promise;
};

const createWorld = () => {
  const tries: PromiseWithResolvers<null>[] = [];
  const events: string[] = [];
  const retries = new Set<() => void>();

  const attachment = createAttachment({
    attach: async () => {
      const answer = Promise.withResolvers<null>();
      tries.push(answer);
      await answer.promise;
    },
    onAttached: () => {
      events.push("attached");
    },
    onError: ({ message }) => {
      events.push(message);
    },
    retry: (run) => {
      retries.add(run);

      return () => {
        retries.delete(run);
      };
    },
  });

  return {
    attachment,
    events,
    retries,
    tries,
    accept: async (index: number) => {
      tries[index]?.resolve(null);
      await settled();
    },
    refuse: async (index: number) => {
      tries[index]?.reject(new Error("refused"));
      await settled();
    },
    retryNow: () => {
      for (const run of retries) {
        retries.delete(run);
        run();
      }
    },
  };
};

describe(createAttachment, () => {
  it("is attached only after Rex accepts", async () => {
    const { accept, attachment, events } = createWorld();
    attachment.start();

    expect(attachment.isAttached()).toBeFalsy();

    await accept(0);

    expect(attachment.isAttached()).toBeTruthy();
    expect(events).toStrictEqual(["attached"]);
  });

  it("tries again until it works, and reports the problem once", async () => {
    const { accept, attachment, events, refuse, retryNow } = createWorld();
    attachment.start();
    await refuse(0);
    retryNow();
    await refuse(1);
    retryNow();
    await accept(2);

    expect(attachment.isAttached()).toBeTruthy();
    expect(events).toStrictEqual(["refused", "attached"]);
  });

  it("stops trying when the connection drops", async () => {
    const { attachment, refuse, retries } = createWorld();
    attachment.start();
    await refuse(0);
    attachment.stop();

    expect(retries.size).toBe(0);
  });

  it("ignores an answer from before a drop", async () => {
    const { accept, attachment, events, refuse, retries } = createWorld();
    attachment.start();
    attachment.stop();
    await accept(0);

    expect(attachment.isAttached()).toBeFalsy();

    attachment.start();
    attachment.stop();
    await refuse(1);

    expect(retries.size).toBe(0);
    expect(events).toStrictEqual([]);
  });
});
