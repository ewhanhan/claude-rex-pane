import { describe, expect, it } from "vite-plus/test";

import { newerView } from "./session.ts";

describe(newerView, () => {
  it("keeps the highest revision of one session", () => {
    const held = { revision: 4, session_id: "a" };

    expect(newerView(held, { revision: 3, session_id: "a" })).toBe(held);
    expect(newerView(held, { revision: 1, session_id: "b" }).revision).toBe(1);
  });
});
