import { describe, expect, it } from "vite-plus/test";

import { createSessionFinder } from "./session-finder.ts";

const KEY = "folder-key";

interface World {
  readonly answered?: Readonly<Record<string, string>>;
  readonly failures?: Error[];
  readonly remembered?: string;
  readonly sessions?: readonly string[];
}

const atOnce = async () => {
  await Promise.resolve();
};

const createWorld = ({
  answered = {},
  failures = [],
  remembered,
  sessions = [],
}: World = {}) => {
  const running = new Set(sessions);
  const created: (string | null)[] = [];
  const memory = { id: remembered ?? null };

  const answer = async () => {
    await Promise.resolve();
    const failure = failures.shift();

    if (failure !== undefined) {
      throw failure;
    }
  };

  const create = async (key: string | null) => {
    await answer();
    created.push(key);
    const repeated = answered[key ?? ""];

    if (repeated !== undefined) {
      return repeated;
    }

    const id = `new-${created.length}`;
    running.add(id);

    return id;
  };

  const list = async () => {
    await answer();

    return [...running];
  };

  const finder = (untilSeen: () => Promise<void> = atOnce) =>
    createSessionFinder({
      create,
      list,
      untilSeen,
      memory: {
        recall: async () => await Promise.resolve({ id: memory.id, key: KEY }),
        remember: async (id) => {
          await Promise.resolve();
          memory.id = id;
        },
      },
    });

  return { created, finder, memory, running };
};

describe(createSessionFinder, () => {
  it("returns to the folder's session", async () => {
    const world = createWorld({
      remembered: "mine",
      sessions: ["other", "mine"],
    });

    await expect(world.finder()()).resolves.toBe("mine");
    expect(world.created).toStrictEqual([]);
  });

  it("leaves another folder's session alone", async () => {
    const world = createWorld({ sessions: ["other"] });

    await expect(world.finder()()).resolves.toBe("new-1");
    expect(world.memory.id).toBe("new-1");
  });

  it("creates one session when asked twice at once", async () => {
    const world = createWorld();
    const find = world.finder();

    await expect(Promise.all([find(), find()])).resolves.toStrictEqual([
      "new-1",
      "new-1",
    ]);
    await expect(find()).resolves.toBe("new-1");
    expect(world.created).toStrictEqual([KEY]);
  });

  it("starts a new session once the folder's own has ended", async () => {
    const world = createWorld({
      answered: { [KEY]: "ended" },
      remembered: "ended",
    });

    await expect(world.finder()()).resolves.toBe("new-2");
    expect(world.created).toStrictEqual([KEY, null]);
    expect(world.memory.id).toBe("new-2");
  });

  it("looks again after a lookup that failed", async () => {
    const { finder } = createWorld({
      failures: [new Error("busy")],
      remembered: "own",
      sessions: ["own"],
    });

    const find = finder();

    await expect(find()).rejects.toThrow("busy");
    await expect(find()).resolves.toBe("own");
  });

  it("creates no session until the pane is seen", async () => {
    const world = createWorld();
    const eye = Promise.withResolvers<undefined>();
    const asked = Promise.withResolvers<undefined>();

    const found = world.finder(async () => {
      asked.resolve(undefined);
      await eye.promise;
    })();

    await asked.promise;

    expect(world.created).toStrictEqual([]);

    eye.resolve(undefined);

    await expect(found).resolves.toBe("new-1");
  });

  it("uses a session that appeared before the pane was seen", async () => {
    const world = createWorld();

    const find = world.finder(async () => {
      await Promise.resolve();
      world.running.add("theirs");
      world.memory.id = "theirs";
    });

    await expect(find()).resolves.toBe("theirs");
    expect(world.created).toStrictEqual([]);
  });
});
