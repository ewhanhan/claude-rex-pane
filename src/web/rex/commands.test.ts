import { describe, expect, it, vi } from "vite-plus/test";

import { createRex } from "./client.ts";
import { createCommands } from "./commands.ts";

type Handlers = Parameters<Parameters<typeof createRex>[0]["connect"]>[0];

const createWorld = () => {
  const sent: string[] = [];
  const sockets: Handlers[] = [];

  const { call, start } = createRex({
    connect: (handlers) => {
      sockets.push(handlers);

      return {
        isOpen: () => true,
        send: (text) => {
          sent.push(text);
        },
      };
    },
    retry: () => vi.fn<() => void>(),
  });

  start({
    onEvent: vi.fn<() => void>(),
    onStatus: vi.fn<() => void>(),
    onWelcome: vi.fn<() => void>(),
  });
  sockets[0]?.onMessage('{"type":"welcome"}');

  return {
    sent,
    commands: createCommands({ call, cwd: "/work", label: "Work" }),
    answer: (payload: string) => {
      sockets[0]?.onMessage(
        `{"type":"response","id":"1","payload":${payload}}`
      );
    },
  };
};

describe(createCommands, () => {
  it("adds a tab without moving the focus in Rex", async () => {
    const { answer, commands, sent } = createWorld();
    const added = commands.addTab("s");
    answer('{"window_id":"w"}');

    await expect(added).resolves.toBe("w");
    expect(JSON.parse(sent[0] ?? "")).toMatchObject({
      method: "session.new_window",
      payload: { focus: false, session_id: "s" },
    });
  });

  it("splits beside a block without moving the focus in Rex", async () => {
    const { answer, commands, sent } = createWorld();

    const added = commands.split({
      anchorId: "a",
      direction: "vertical",
      sessionId: "s",
    });

    answer('{"block_ids":["b"]}');

    await expect(added).resolves.toBe("b");
    expect(JSON.parse(sent[0] ?? "")).toMatchObject({
      method: "session.new_split",
      payload: { anchor_id: "a", direction: "vertical", focus: false },
    });
  });

  it("splits where Rex likes when it has no block to split", async () => {
    const { answer, commands, sent } = createWorld();

    const added = commands.split({
      anchorId: null,
      direction: "horizontal",
      sessionId: "s",
    });

    answer("{}");

    await expect(added).resolves.toBeNull();
    expect(sent[0]).not.toContain("anchor_id");
  });

  it("returns a session in the page's own types", async () => {
    const { answer, commands } = createWorld();
    const session = commands.readSession("s");
    answer('{"session_id":"s","revision":3,"windows":[{"window_id":"w"}]}');

    await expect(session).resolves.toMatchObject({
      id: "s",
      revision: 3,
      tabs: [{ id: "w" }],
    });
  });
});
