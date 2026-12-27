import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

import { createInputQueue } from "./input-queue.ts";

const createWorld = () => {
  const requests: string[] = [];
  const answers: PromiseWithResolvers<null>[] = [];
  const link = { isUp: true };
  const losses: string[] = [];

  const queue = createInputQueue<string>({
    canSend: () => link.isUp,
    onLost: () => {
      losses.push("lost");
    },
    send: async (input) => {
      const answer = Promise.withResolvers<null>();
      requests.push(input.kind === "text" ? input.text : input.report);
      answers.push(answer);
      await answer.promise;
    },
  });

  const fail = async () => {
    answers.shift()?.reject(new Error("failed"));
    await vi.advanceTimersByTimeAsync(0);
  };

  return {
    fail,
    losses,
    queue,
    requests,
    accept: async () => {
      answers.shift()?.resolve(null);
      await vi.advanceTimersByTimeAsync(0);
    },
    drop: async () => {
      link.isUp = false;
      await fail();
    },
    pause: async () => {
      await vi.advanceTimersByTimeAsync(1000);
    },
    reconnect: () => {
      link.isUp = true;
      queue.resume();
    },
  };
};

describe(createInputQueue, () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends one request at a time, with everything typed meanwhile", async () => {
    const { accept, queue, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    queue.add("c");

    expect(requests).toStrictEqual(["a"]);

    await accept();

    expect(requests).toStrictEqual(["a", "bc"]);
  });

  it("keeps keys typed while it can't send, in order", async () => {
    const { accept, drop, losses, queue, reconnect, requests } = createWorld();
    queue.add("a");
    await accept();
    await drop();
    queue.add("b");
    queue.add("c");

    expect(requests).toStrictEqual(["a"]);

    reconnect();

    expect(requests).toStrictEqual(["a", "bc"]);
    expect(losses).toStrictEqual([]);
  });

  it("never runs a command with a piece missing", async () => {
    const { accept, drop, losses, pause, queue, reconnect, requests } =
      createWorld();

    queue.add("rm -rf ");
    await accept();
    queue.add(".");
    queue.add("/bu");
    await drop();
    queue.add("i");
    await pause();
    queue.add("l");
    reconnect();
    queue.add("d\r");

    expect(requests).toStrictEqual(["rm -rf ", "."]);
    expect(losses).toStrictEqual(["lost"]);
  });

  it("takes new keys once it can send and the person has paused", async () => {
    const { drop, pause, queue, reconnect, requests } = createWorld();
    queue.add("a");
    await drop();
    reconnect();
    queue.add("b");
    await pause();
    queue.add("c");

    expect(requests).toStrictEqual(["a", "c"]);
  });

  it("keeps keys again in a later drop that lost nothing", async () => {
    const { accept, drop, pause, queue, reconnect, requests } = createWorld();
    queue.add("a");
    await drop();
    reconnect();
    await pause();
    await drop();
    queue.add("b");
    reconnect();
    await accept();

    expect(requests).toStrictEqual(["a", "b"]);
  });

  it("discards the rest of the line when Rex refuses a piece", async () => {
    const { fail, losses, pause, queue, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    await fail();
    queue.add("c");

    expect(requests).toStrictEqual(["a"]);
    expect(losses).toStrictEqual(["lost"]);

    await pause();
    queue.add("d");

    expect(requests).toStrictEqual(["a", "d"]);
  });

  it("sends the pointer's input in order, but never keeps it", async () => {
    const { accept, drop, queue, reconnect, requests } = createWorld();
    queue.add("a");
    queue.addPointer("<click>");
    queue.add("b");
    await accept();
    await accept();
    await drop();
    queue.addPointer("<late click>");
    queue.add("c");
    reconnect();

    expect(requests).toStrictEqual(["a", "<click>b", "c"]);
  });

  it("sends a mouse report by itself, in order, but never keeps it", async () => {
    const { accept, drop, queue, reconnect, requests } = createWorld();
    queue.add("a");
    queue.add("b");
    queue.addMouse("<press>");
    queue.addMouse("<release>");
    queue.add("c");
    queue.add("d");
    await accept();
    await accept();
    await accept();
    await accept();
    await accept();

    expect(requests).toStrictEqual(["a", "b", "<press>", "<release>", "cd"]);

    await drop();
    queue.addMouse("<late press>");
    reconnect();

    expect(requests).toHaveLength(5);
  });

  it("sends nothing when there is nothing to resume", () => {
    const { queue, requests } = createWorld();
    queue.resume();

    expect(requests).toStrictEqual([]);
  });
});
