import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

import { createFeed } from "./feed.ts";
import type { ChannelHandlers, FeedStatus } from "./feed.ts";
import { RexError } from "./rex/errors.ts";
import { snapshotWith } from "./rex/snapshot.fixture.ts";

const NONCE = 7n;

const encode = (text: string) => new TextEncoder().encode(text);

const framed = (body: Record<string, number | string>) =>
  encode(`\u001B_rex1;${NONCE};${JSON.stringify(body)}\u001B\\`);

const welcome = () => {
  const bytes = new Uint8Array(32);
  bytes[0] = 0x81;
  bytes.fill(9, 1, 17);
  new DataView(bytes.buffer).setBigUint64(24, NONCE, true);

  return bytes;
};

const SCREEN = "\u001BcSCREEN";
const HISTORY = "\u001Bc\u001B[?2026hHISTORY\u001B[?2026l";
const EXIT = "\r\n\u001B[2m[process exited with code 3]\u001B[0m\r\n";
const HISTORY_AND_EXIT = `\u001Bc\u001B[?2026hHISTORY${EXIT}\u001B[?2026l`;

const resize = framed({ cols: 80, rows: 24, type: "resize" });
const exit = framed({ exit_code: 3, type: "child_exited" });
const theme = framed({ background: "#272a38", type: "theme" });

interface FakeChannel extends ChannelHandlers {
  closed: boolean;
  sent: Uint8Array[];
}

const harness = () => {
  const channels: FakeChannel[] = [];
  const writes: string[] = [];
  const unprocessed: (() => void)[] = [];
  const retries: (() => void)[] = [];
  const failures: RexError[] = [];
  const during: (() => void)[] = [];
  const duringHistory: (() => void)[] = [];
  const counts = { history: 0, screen: 0, ticket: 0 };
  const statuses: FeedStatus[] = [];
  const sizes: [number, number][] = [];
  const decoder = new TextDecoder();

  const feed = createFeed({
    connect: (handlers) => {
      const channel: FakeChannel = { ...handlers, closed: false, sent: [] };
      channels.push(channel);

      return {
        close: () => {
          channel.closed = true;
        },
        send: (bytes) => {
          channel.sent.push(bytes);
        },
      };
    },
    onStatus: (status) => {
      statuses.push(status);
    },
    onTheme: ({ background = "" }) => {
      writes.push(`theme ${background}`);
    },
    readHistory: async () => {
      await Promise.resolve();
      counts.history += 1;

      for (const arrive of duringHistory) {
        arrive();
      }

      return "HISTORY";
    },
    readScreen: async () => {
      await Promise.resolve();
      counts.screen += 1;

      for (const arrive of during) {
        arrive();
      }

      return "SCREEN";
    },
    ready: async () => {
      await Promise.resolve();
    },
    retry: (run) => {
      retries.push(run);

      return () => {
        retries.length = 0;
      };
    },
    screen: {
      replace: (content) => {
        writes.push(content);
      },
      resize: (columns, rows) => {
        sizes.push([columns, rows]);
      },
      write: (data, done) => {
        writes.push(
          data instanceof Uint8Array ? decoder.decode(data.slice(0, 40)) : data
        );

        if (done !== undefined) {
          unprocessed.push(done);
        }
      },
    },
    ticket: async () => {
      await Promise.resolve();
      counts.ticket += 1;
      const failure = failures.shift();

      if (failure !== undefined) {
        throw failure;
      }

      return Uint8Array.of(5);
    },
  });

  const channel = () => {
    const last = channels.at(-1);

    if (last === undefined) {
      throw new Error("No channel was opened");
    }

    return last;
  };

  const goLive = async () => {
    await vi.advanceTimersByTimeAsync(0);
    channel().onOpen();
    channel().onMessage(welcome());
  };

  const paint = async () => {
    channel().onMessage(resize);
    await vi.advanceTimersByTimeAsync(500);
  };

  const drain = () => {
    for (const done of unprocessed.splice(0)) {
      done();
    }
  };

  return {
    channel,
    channels,
    counts,
    drain,
    during,
    duringHistory,
    failures,
    feed,
    goLive,
    paint,
    retries,
    sizes,
    statuses,
    writes,
  };
};

const started = async () => {
  const world = harness();
  world.feed.setActive(true);
  await world.goLive();

  return world;
};

describe("terminal feed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays paused until shown", () => {
    const world = harness();

    expect(world.feed.status()).toBe("paused");
    expect(world.counts.ticket).toBe(0);
  });

  it("opens with a ticket, paints the screen, then adds the history", async () => {
    const world = await started();
    await world.paint();
    world.channel().onMessage(encode("tail"));

    expect(world.feed.status()).toBe("live");
    expect(world.channel().sent).toStrictEqual([Uint8Array.of(1, 5)]);
    expect(world.writes).toStrictEqual([SCREEN, SCREEN, HISTORY, "tail"]);
    expect(world.sizes).toStrictEqual([[80, 24]]);
    expect(world.statuses).toStrictEqual(["connecting", "live"]);
  });

  it("sets the colors that a program changed after the theme", async () => {
    const { channel, paint, writes } = await started();
    channel().onMessage(snapshotWith({ background: [0x33, 0x11, 0x22] }));
    channel().onMessage(resize);
    channel().onMessage(theme);
    await paint();

    expect(writes).toStrictEqual([
      SCREEN,
      "theme #272a38",
      "\u001Bc\u001B]11;#331122\u001B\\SCREEN",
      HISTORY,
    ]);
  });

  it("shows the screen before the stream has sent anything", async () => {
    const world = harness();
    world.feed.setActive(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(world.feed.status()).toBe("connecting");
    expect(world.writes).toStrictEqual([SCREEN]);
  });

  it("reads the screen again when output arrives meanwhile, then replays", async () => {
    const world = await started();
    world.during.push(() => {
      world.channel().onMessage(encode(`${world.counts.screen}`));
    });
    await world.paint();

    expect(world.counts.screen).toBe(6);
    expect(world.writes).toStrictEqual([SCREEN, SCREEN, "6", HISTORY]);
  });

  it("shows output at once while the history waits for a quiet moment", async () => {
    const world = await started();
    world.duringHistory.push(() => {
      if (world.counts.history < 3) {
        world.channel().onMessage(encode(`busy ${world.counts.history}`));
      }
    });
    await world.paint();

    expect(world.writes).toStrictEqual([
      SCREEN,
      SCREEN,
      "busy 1",
      "busy 2",
      HISTORY,
    ]);
  });

  it("keeps the live screen when output never pauses", async () => {
    const world = await started();
    world.duringHistory.push(() => {
      world.channel().onMessage(encode("."));
    });
    await world.paint();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(world.counts.history).toBe(8);
    expect(world.writes).not.toContain(HISTORY);
    expect(world.feed.status()).toBe("live");
  });

  it("takes Rex's copy again on request, in one step", async () => {
    const world = await started();
    await world.paint();
    world.feed.refresh();
    await vi.advanceTimersByTimeAsync(500);

    expect(world.writes).toStrictEqual([SCREEN, SCREEN, HISTORY, HISTORY]);
  });

  it("reads Rex's copy once when asked twice at the same time", async () => {
    const world = await started();
    await world.paint();
    world.feed.refresh();
    world.feed.refresh();
    await vi.advanceTimersByTimeAsync(500);

    expect(world.counts.history).toBe(2);
  });

  it("lets the first paint finish when asked for a copy meanwhile", async () => {
    const world = await started();
    world.during.push(() => {
      world.during.length = 0;
      world.channel().onMessage(encode("late"));
    });
    world.channel().onMessage(resize);
    world.feed.refresh();
    await vi.advanceTimersByTimeAsync(500);

    expect(world.writes).toStrictEqual([SCREEN, SCREEN, HISTORY]);
  });

  it("drops a copy that was read before a resize", async () => {
    const world = await started();
    await world.paint();
    world.duringHistory.push(() => {
      world.duringHistory.length = 0;
      world.channel().onMessage(resize);
    });
    world.feed.refresh();
    await vi.advanceTimersByTimeAsync(500);

    expect(world.counts.history).toBe(3);
    expect(world.writes).toStrictEqual([SCREEN, SCREEN, HISTORY, HISTORY]);
  });

  it("shows the exit code of a program that ended before it was shown", async () => {
    const world = await started();
    world.channel().onMessage(resize);
    world.channel().onMessage(exit);
    await vi.advanceTimersByTimeAsync(500);

    expect(world.writes).toStrictEqual([
      SCREEN,
      SCREEN,
      EXIT,
      HISTORY_AND_EXIT,
    ]);
  });

  it("keeps the exit code when Rex's copy arrives after it", async () => {
    const world = await started();
    world.duringHistory.push(() => {
      world.duringHistory.length = 0;
      world.channel().onMessage(exit);
    });
    await world.paint();

    expect(world.writes).toStrictEqual([
      SCREEN,
      SCREEN,
      EXIT,
      HISTORY_AND_EXIT,
    ]);
  });

  it("shows the exit code once, below the last output", async () => {
    const world = await started();
    await world.paint();
    world.channel().onMessage(encode("last"));
    world.channel().onMessage(exit);
    await vi.advanceTimersByTimeAsync(500);

    expect(world.writes.slice(3)).toStrictEqual(["last", EXIT]);

    world.feed.refresh();
    await vi.advanceTimersByTimeAsync(500);

    expect(world.writes.slice(5)).toStrictEqual([HISTORY_AND_EXIT]);
  });

  it("has nothing to take from Rex while hidden", async () => {
    const world = await started();
    await world.paint();
    world.feed.setActive(false);
    world.feed.refresh();
    await vi.advanceTimersByTimeAsync(500);

    expect(world.counts.history).toBe(1);
  });

  it("closes the socket when hidden and starts fresh when shown", async () => {
    const world = await started();
    world.feed.setActive(false);

    expect(world.feed.status()).toBe("paused");
    expect(world.channel().closed).toBeTruthy();

    world.feed.setActive(true);
    await world.goLive();

    expect(world.channels).toHaveLength(2);
    expect(world.channel().sent[0]?.[0]).toBe(1);
  });

  it("resumes a dropped socket from the last byte received", async () => {
    const world = await started();
    await world.paint();
    world.channel().onClose(1006);
    world.retries.at(-1)?.();
    await world.goLive();
    const hello = world.channel().sent[0] ?? new Uint8Array(25);

    expect(hello[0]).toBe(2);
    expect(new DataView(hello.buffer).getBigUint64(17, true)).toBe(
      BigInt(resize.length)
    );
    expect(world.counts.ticket).toBe(1);
    expect(world.feed.status()).toBe("live");
  });

  it.each([1000, 1013])("starts over after close code %i", async (code) => {
    const world = await started();
    world.channel().onClose(code);
    world.retries.at(-1)?.();
    await world.goLive();

    expect(world.channel().sent[0]?.[0]).toBe(1);
    expect(world.counts.ticket).toBe(2);
  });

  it("starts over when Rex rejects a resume", async () => {
    const world = await started();
    world.channel().onClose(1006);
    world.retries.at(-1)?.();
    world.channel().onMessage(Uint8Array.of(0x82, 3));
    world.channel().onClose(1006);
    world.retries.at(-1)?.();
    await world.goLive();

    expect(world.channel().sent[0]?.[0]).toBe(1);
  });

  it.each([1, 17, 31])(
    "starts over after a welcome cut to %i bytes",
    async (length) => {
      const world = harness();
      world.feed.setActive(true);
      await vi.advanceTimersByTimeAsync(0);
      world.channel().onOpen();
      world.channel().onMessage(welcome().slice(0, length));

      expect(world.channel().closed).toBeTruthy();

      world.channel().onClose(1000);
      world.retries.at(-1)?.();
      await world.goLive();

      expect(world.feed.status()).toBe("live");
      expect(world.counts.ticket).toBe(2);
    }
  );

  it("ends when the block closes", async () => {
    const world = await started();
    world.channel().onClose(4000);
    world.feed.setActive(true);

    expect(world.feed.status()).toBe("closed");
  });

  it("ends when the block is gone", async () => {
    const world = harness();
    world.failures.push(new RexError("not_found", "gone"));
    world.feed.setActive(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(world.feed.status()).toBe("closed");
  });

  it("retries when the ticket fails for another reason", async () => {
    const world = harness();
    world.failures.push(new RexError("disconnected", "lost"));
    world.feed.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    world.retries.at(-1)?.();
    await world.goLive();

    expect(world.feed.status()).toBe("live");
  });

  it("drops a flooding stream and returns once the screen catches up", async () => {
    const world = await started();
    await world.paint();
    const chunk = new Uint8Array(1024 * 1024);

    for (let index = 0; index < 9; index += 1) {
      world.channel().onMessage(chunk);
    }

    expect(world.feed.status()).toBe("paused");
    expect(world.channel().closed).toBeTruthy();
    expect(world.writes).toHaveLength(12);

    world.drain();
    await world.goLive();

    expect(world.feed.status()).toBe("live");
    expect(world.channel().sent[0]?.[0]).toBe(1);
  });

  it("waits for a flood to drain even if hidden and shown meanwhile", async () => {
    const world = await started();
    await world.paint();

    for (let index = 0; index < 9; index += 1) {
      world.channel().onMessage(new Uint8Array(1024 * 1024));
    }

    world.feed.setActive(false);
    world.feed.setActive(true);

    expect(world.channels).toHaveLength(1);

    world.drain();
    await vi.advanceTimersByTimeAsync(0);

    expect(world.channels).toHaveLength(2);
  });

  it("recovers from a flood that arrives while the screen is being read", async () => {
    const world = await started();
    world.during.push(() => {
      world.during.length = 0;

      for (let index = 0; index < 9; index += 1) {
        world.channel().onMessage(new Uint8Array(1024 * 1024));
      }
    });
    await world.paint();

    expect(world.channels).toHaveLength(2);
    expect(world.feed.status()).toBe("connecting");
  });
});
