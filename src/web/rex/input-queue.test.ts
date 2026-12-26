import { describe, expect, it } from "vite-plus/test";

import { RexError } from "../rex.ts";
import { createInputQueue } from "./input-queue.ts";

const offline = () => new RexError("disconnected", "Not connected to Rex");

const cutOff = () => new RexError("interrupted", "Connection to Rex lost");

const settled = async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setTimeout(() => {
    resolve(null);
  }, 0);
  await promise;
};

const createWorld = () => {
  const requests: string[] = [];
  const answers: PromiseWithResolvers<null>[] = [];

  const queue = createInputQueue(async (data) => {
    const answer = Promise.withResolvers<null>();
    requests.push(data);
    answers.push(answer);
    await answer.promise;
  });

  return {
    queue,
    requests,
    accept: async () => {
      answers.shift()?.resolve(null);
      await settled();
    },
    fail: async (error: Error) => {
      answers.shift()?.reject(error);
      await settled();
    },
  };
};

describe(createInputQueue, () => {
  it("sends one request at a time, with everything typed meanwhile", async () => {
    const { accept, queue, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    queue.add("c");

    expect(requests).toStrictEqual(["a"]);

    await accept();

    expect(requests).toStrictEqual(["a", "bc"]);
  });

  it("keeps keys that never left, in order, until it can send", async () => {
    const { fail, queue, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    await fail(offline());

    expect(requests).toStrictEqual(["a"]);

    queue.resume();

    expect(requests).toStrictEqual(["a", "ab"]);
  });

  it("adds new keys behind the ones it kept", async () => {
    const { fail, queue, requests } = createWorld();
    queue.add("a");
    await fail(offline());
    queue.add("b");

    expect(requests).toStrictEqual(["a", "ab"]);
  });

  it("never sends keys twice that Rex may have received", async () => {
    const { fail, queue, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    await fail(cutOff());

    expect(requests).toStrictEqual(["a", "b"]);
  });

  it("goes on with later keys when Rex refuses some", async () => {
    const { fail, queue, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    await fail(new RexError("invalid", "No"));

    expect(requests).toStrictEqual(["a", "b"]);
  });

  it("sends nothing when there is nothing to resume", () => {
    const { queue, requests } = createWorld();
    queue.resume();

    expect(requests).toStrictEqual([]);
  });
});
