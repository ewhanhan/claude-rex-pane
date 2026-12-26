import type { ProcessState } from "./api.ts";

const lastPart = (path: string) => path.split("/").at(-1) ?? "";

const shorten = (path: string, home: string) =>
  home !== "" && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path;

export const titleFrom = (
  { child, foreground }: Pick<ProcessState, "child" | "foreground">,
  home: string
) => {
  const running = foreground ?? child;

  const command = [running?.script, running?.argv0, running?.name].find(
    (candidate) => (candidate ?? "") !== ""
  );

  const path = running?.cwd ?? "";

  return {
    path,
    folder: shorten(path, home),
    program: lastPart(command ?? "").replace(/^-/u, ""),
  };
};

export type Title = ReturnType<typeof titleFrom>;
