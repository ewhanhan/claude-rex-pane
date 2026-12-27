import { describe, expect, it } from "vite-plus/test";

import { newerSession } from "./state.ts";

const session = (id: string, revision: number) => ({
  id,
  revision,
  activeTabId: null,
  tabs: [],
});

describe(newerSession, () => {
  it("keeps the highest revision of one session", () => {
    const held = session("a", 4);
    const same = session("a", 4);

    expect(newerSession(held, session("a", 3))).toBe(held);
    expect(newerSession(held, same)).toBe(same);
    expect(newerSession(null, held)).toBe(held);
  });

  it("takes another session at any revision", () => {
    const other = session("b", 1);

    expect(newerSession(session("a", 4), other)).toBe(other);
  });
});
