import { describe, expect, it } from "vite-plus/test";

import {
  controlFrame,
  controlMessage,
  newSession,
  performRequest,
  serverEvent,
} from "./api.ts";

describe("control messages", () => {
  it("reads an error response, which has no payload", () => {
    const failure = {
      error: { code: "session_not_found", message: "gone" },
      id: "1",
      type: "response",
    };

    expect(controlMessage.parse(failure)).toStrictEqual(failure);
  });

  it("reads events and requests that carry no payload or args", () => {
    expect(serverEvent.parse({ type: "later" })).toStrictEqual({
      type: "later",
    });
    expect(
      performRequest.parse({ action: "pane.split", call_id: "2" })
    ).toStrictEqual({ action: "pane.split", call_id: "2" });
  });

  it.each([
    '{"type":"response","id":"1","error":{"code":"nope"}}',
    '{"type":"response","id":"1","error":"nope"}',
  ])("still names the request when the answer is %s", (text) => {
    expect(controlFrame.parse(text)).toMatchObject({
      error: { code: "unreadable" },
      id: "1",
    });
  });

  it.each(["", "not json", "[]", '{"type":"later"}', '{"type":"response"}'])(
    "rejects %j without throwing",
    (text) => {
      expect(controlFrame.safeParse(text).success).toBeFalsy();
    }
  );
});

describe(newSession, () => {
  const folder = { cwd: "/work", label: "pane" };

  const layout = {
    block: {
      flavor: "com.superlogical.terminal.shell",
      options: { cwd: "/work" },
    },
  };

  it("opens one shell in the folder, and repeats the folder's key", () => {
    expect(newSession({ ...folder, key: "folder-key" })).toStrictEqual({
      idempotency_key: "rex-pane:folder-key",
      initial_windows: [{ layout }],
      label: "pane",
    });
  });

  it("leaves the key out when there is none", () => {
    expect(newSession({ ...folder, key: null })).toStrictEqual({
      initial_windows: [{ layout }],
      label: "pane",
    });
  });
});
