import type { SessionView } from "./api.ts";

export const newerView = (held: SessionView | null, next: SessionView) =>
  held === null ||
  held.session_id !== next.session_id ||
  next.revision >= held.revision
    ? next
    : held;
