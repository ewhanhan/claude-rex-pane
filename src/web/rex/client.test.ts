import { describe, expect, it, vi } from "vite-plus/test";

import { createRex } from "./client.ts";

type Handlers = Parameters<Parameters<typeof createRex>[0]["connect"]>[0];

const WELCOME = '{"type":"welcome"}';

const createWorld = () => {
  const events: string[] = [];
  const sent: string[] = [];
  const sockets: Handlers[] = [];
  const line = { isOpen: true };

  const rex = createRex({
    connect: (handlers) => {
      sockets.push(handlers);

      return {
        isOpen: () => line.isOpen,
        send: (text) => {
          sent.push(text);
        },
      };
    },
    retry: () => vi.fn<() => void>(),
  });

  rex.start({
    onEvent: ({ type }) => {
      events.push(type);
    },
    onStatus: (status) => {
      events.push(status);
    },
    onWelcome: () => {
      events.push("welcome");
    },
  });

  return {
    events,
    line,
    rex,
    sent,
    drop: () => {
      sockets.at(-1)?.onClose();
    },
    receive: (text: string) => {
      sockets.at(-1)?.onMessage(text);
    },
  };
};

describe(createRex, () => {
  it("sends nothing before Rex's welcome", async () => {
    const { rex, sent } = createWorld();

    const request = rex.call("session.list", {});

    await expect(request).rejects.toMatchObject({ code: "disconnected" });
    await expect(request).rejects.toThrow("nothing changed");
    expect(sent).toStrictEqual([]);
  });

  it("sends nothing on a socket that is closing", async () => {
    const { line, receive, rex, sent } = createWorld();
    receive(WELCOME);
    line.isOpen = false;

    expect(rex.isConnected()).toBeFalsy();
    await expect(rex.call("session.list", {})).rejects.toMatchObject({
      code: "disconnected",
    });
    expect(sent).toStrictEqual([]);
  });

  it("gives each answer to its own request", async () => {
    const { receive, rex } = createWorld();
    receive(WELCOME);
    const list = rex.call("session.list", {});
    const undo = rex.call("client.undo_close", {});
    receive('{"type":"response","id":"2","payload":{}}');
    receive('{"type":"response","id":"1","payload":{"sessions":[]}}');

    await expect(undo).resolves.toStrictEqual({});
    await expect(list).resolves.toStrictEqual({ sessions: [] });
  });

  it("fails a request that a drop cuts off", async () => {
    const { drop, events, receive, rex } = createWorld();
    receive(WELCOME);
    const request = rex.call("session.list", {});
    drop();

    await expect(request).rejects.toMatchObject({ code: "disconnected" });
    await expect(request).rejects.toThrow("Check whether the change was made");
    expect(rex.isConnected()).toBeFalsy();
    expect(events).toStrictEqual([
      "connecting",
      "connected",
      "welcome",
      "reconnecting",
    ]);
  });

  it.each([
    '{"type":"response","id":"1","error":{"code":"nope"}}',
    '{"type":"response","id":"1","payload":{}}',
  ])("fails a request at once when its answer is %s", async (answer) => {
    const { receive, rex } = createWorld();
    receive(WELCOME);
    const request = rex.call("session.attach", { session_id: "s" });
    receive(answer);

    await expect(request).rejects.toMatchObject({
      code: "unreadable",
      message: "The answer from Rex could not be read",
    });
  });

  it("goes on after a message that it can't read", () => {
    const { events, receive } = createWorld();
    receive(WELCOME);
    receive("not json");
    receive('{"type":"event","payload":{"type":"session_changed"}}');

    expect(events.at(-1)).toBe("session_changed");
  });
});
