import { describe, expect, it } from "vite-plus/test";

import { resultSchemas } from "./api.ts";
import type { RexMethod, RexParams } from "./api.ts";
import type { Call } from "./rex.ts";
import { createSessionFinder, newerView } from "./session.ts";

const KEY = "folder-key";

interface World {
  readonly answered?: Readonly<Record<string, string>>;
  readonly failures?: Error[];
  readonly remembered?: string;
  readonly sessions?: Readonly<Record<string, string>>;
}

const atOnce = async () => {
  await Promise.resolve();
};

const createWorld = ({
  answered = {},
  failures = [],
  remembered,
  sessions = {},
}: World = {}) => {
  const running = new Map(Object.entries(sessions));
  const created: string[] = [];
  const memory = { id: remembered ?? null };

  const create = (request: string) => {
    created.push(request);

    const repeated = Object.entries(answered).find(([key]) =>
      request.includes(key)
    );

    if (repeated !== undefined) {
      return repeated[1];
    }

    const id = `new-${created.length}`;
    running.set(id, "pane");

    return id;
  };

  const call: Call = async <Method extends RexMethod>(
    method: Method,
    payload: RexParams[Method]
  ) => {
    await Promise.resolve();
    const failure = failures.shift();

    if (failure !== undefined) {
      throw failure;
    }

    return resultSchemas[method].parse(
      method === "session.list"
        ? {
            sessions: [...running].map(([id, label]) => ({
              label,
              session_id: id,
            })),
          }
        : { session_id: create(JSON.stringify(payload)) }
    );
  };

  const finder = (untilSeen: () => Promise<void> = atOnce) =>
    createSessionFinder({
      call,
      untilSeen,
      cwd: "/work",
      label: "pane",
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
  it("returns to the folder's session, whatever it is called now", async () => {
    const world = createWorld({
      remembered: "mine",
      sessions: { mine: "renamed" },
    });

    await expect(world.finder()()).resolves.toBe("mine");
    expect(world.created).toStrictEqual([]);
  });

  it("leaves another folder's session of the same name alone", async () => {
    const world = createWorld({ sessions: { other: "pane" } });

    await expect(world.finder()()).resolves.toBe("new-1");
    expect(world.memory.id).toBe("new-1");
  });

  it("creates one session, in the folder, when asked twice at once", async () => {
    const world = createWorld();
    const find = world.finder();

    await expect(Promise.all([find(), find()])).resolves.toStrictEqual([
      "new-1",
      "new-1",
    ]);
    await expect(find()).resolves.toBe("new-1");
    expect(world.created).toHaveLength(1);
    expect(world.created[0]).toContain('"cwd":"/work"');
    expect(world.created[0]).toContain(KEY);
  });

  it("starts a new session once the folder's own has ended", async () => {
    const world = createWorld({
      answered: { [KEY]: "ended" },
      remembered: "ended",
    });

    await expect(world.finder()()).resolves.toBe("new-2");
    expect(world.memory.id).toBe("new-2");
  });

  it("looks again after a lookup that failed", async () => {
    const { finder } = createWorld({
      failures: [new Error("busy")],
      remembered: "own",
      sessions: { own: "pane" },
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
      world.running.set("theirs", "pane");
      world.memory.id = "theirs";
    });

    await expect(find()).resolves.toBe("theirs");
    expect(world.created).toStrictEqual([]);
  });
});

describe(newerView, () => {
  it("keeps the highest revision of one session", () => {
    const held = { revision: 4, session_id: "a" };

    expect(newerView(held, { revision: 3, session_id: "a" })).toBe(held);
    expect(newerView(held, { revision: 1, session_id: "b" }).revision).toBe(1);
  });
});
