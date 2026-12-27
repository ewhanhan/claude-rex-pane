import { focusedBlock } from "./layout.ts";
import type { Tab } from "./state.ts";

const UNKNOWN_PROGRAM = "Terminal";

interface Running {
  readonly command: string;
  readonly path: string;
}

export interface Title {
  readonly folder: string;
  readonly path: string;
  readonly program: string;
}

const lastPart = (path: string) => path.split("/").at(-1) ?? "";

const shorten = (path: string, home: string) =>
  home !== "" && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path;

export const titleFrom = ({ command, path }: Running, home: string) =>
  ({
    path,
    folder: shorten(path, home),
    program: lastPart(command).replace(/^-/u, ""),
  }) satisfies Title;

export const paneName = (label: string | null, title: Title | undefined) =>
  label ?? title?.program ?? UNKNOWN_PROGRAM;

export const tabName = (tab: Tab, titles: ReadonlyMap<string, Title>) =>
  paneName(tab.label, titles.get(focusedBlock(tab) ?? ""));
