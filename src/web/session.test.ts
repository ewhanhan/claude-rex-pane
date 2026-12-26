import { describe, expect, it } from "vite-plus/test";

import { resultSchemas } from "./api.ts";
import type { RexMethod, RexParams } from "./api.ts";
import type { Call } from "./rex.ts";
import { createSessionFinder, newerView } from "./session.ts";

interface Listed {
  label: string;
  session_id: string;
}

const fakeRex = (sessions: Listed[]) => {
  const created: string[] = [];

  const call: Call = async <Method extends RexMethod>(
    method: Method,
    payload: RexParams[Method]
  ) => {
    await Promise.resolve();

    if (method === "session.list") {
      return resultSchemas[method].parse({ sessions });
    }

    created.push(JSON.stringify(payload));
    const made = `new-${created.length}`;
    sessions.push({ label: "pane", session_id: made });

    return resultSchemas[method].parse({ session_id: made });
  };

  return { call, created };
};

const seen = async () => {
  await Promise.resolve();
};

describe(createSessionFinder, () => {
  it("reuses the session that has the label", async () => {
    const rex = fakeRex([{ label: "pane", session_id: "old" }]);

    const find = createSessionFinder({
      call: rex.call,
      cwd: "/tmp",
      label: "pane",
      untilSeen: seen,
    });

    await expect(find()).resolves.toBe("old");
    expect(rex.created).toStrictEqual([]);
  });

  it("creates one session, in the folder, when asked twice at once", async () => {
    const rex = fakeRex([]);

    const find = createSessionFinder({
      call: rex.call,
      cwd: "/work",
      label: "pane",
      untilSeen: seen,
    });

    await expect(Promise.all([find(), find()])).resolves.toStrictEqual([
      "new-1",
      "new-1",
    ]);
    await expect(find()).resolves.toBe("new-1");
    expect(rex.created).toHaveLength(1);
    expect(rex.created[0]).toContain('"cwd":"/work"');
  });

  it("creates no session until the pane is seen", async () => {
    const rex = fakeRex([]);
    const eye = Promise.withResolvers<undefined>();
    const asked = Promise.withResolvers<undefined>();

    const find = createSessionFinder({
      call: rex.call,
      cwd: "/work",
      label: "pane",
      untilSeen: async () => {
        asked.resolve(undefined);
        await eye.promise;
      },
    });

    const found = find();
    await asked.promise;

    expect(rex.created).toStrictEqual([]);

    eye.resolve(undefined);

    await expect(found).resolves.toBe("new-1");
  });

  it("uses a session that appeared before the pane was seen", async () => {
    const sessions: Listed[] = [];
    const rex = fakeRex(sessions);

    const find = createSessionFinder({
      call: rex.call,
      cwd: "/work",
      label: "pane",
      untilSeen: async () => {
        await Promise.resolve();
        sessions.push({ label: "pane", session_id: "other" });
      },
    });

    await expect(find()).resolves.toBe("other");
    expect(rex.created).toStrictEqual([]);
  });
});

describe(newerView, () => {
  it("keeps the highest revision of one session", () => {
    const held = { revision: 4, session_id: "a" };

    expect(newerView(held, { revision: 3, session_id: "a" })).toBe(held);
    expect(newerView(held, { revision: 1, session_id: "b" }).revision).toBe(1);
  });
});
