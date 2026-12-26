import { describe, expect, it } from "vite-plus/test";

import {
  controlFrame,
  controlMessage,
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
