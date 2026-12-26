import { describe, expect, it } from "vite-plus/test";

import { controlMessage, performRequest, serverEvent } from "./api.ts";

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
});
