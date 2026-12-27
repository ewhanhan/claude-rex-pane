import { describe, expect, it } from "vite-plus/test";

import type { Tab } from "./state.ts";
import { paneName, tabName, titleFrom } from "./title.ts";

const HOME = "/Users/ada";

describe(titleFrom, () => {
  it("names a login shell at home the way Rex does", () => {
    expect(titleFrom({ command: "-zsh", path: HOME }, HOME)).toStrictEqual({
      folder: "~",
      path: HOME,
      program: "zsh",
    });
  });

  it("shortens a command and a folder in home", () => {
    const path = `${HOME}/dev/app`;

    expect(titleFrom({ path, command: "/opt/bin/nvim" }, HOME)).toStrictEqual({
      path,
      folder: "~/dev/app",
      program: "nvim",
    });
  });

  it("shows a folder outside home in full", () => {
    expect(
      titleFrom({ command: "zsh", path: "/Users/adam" }, HOME).folder
    ).toBe("/Users/adam");
  });

  it("leaves both parts empty when nothing is known", () => {
    expect(titleFrom({ command: "", path: "" }, "")).toStrictEqual({
      folder: "",
      path: "",
      program: "",
    });
  });
});

describe(tabName, () => {
  const vim = titleFrom({ command: "vim", path: HOME }, HOME);
  const titles = new Map([["b", vim]]);

  const tab: Tab = {
    focusedId: "b",
    id: "t",
    label: null,
    layers: [{ blockIds: ["a", "b"], isFloating: false, leaves: [] }],
  };

  it("prefers the name that a person gave", () => {
    expect(tabName({ ...tab, label: "deploy" }, titles)).toBe("deploy");
  });

  it("uses the program in the focused pane", () => {
    expect(tabName(tab, titles)).toBe("vim");
  });

  it("says Terminal until the program is known", () => {
    expect(tabName({ ...tab, focusedId: null }, titles)).toBe("Terminal");
    expect(tabName({ ...tab, layers: [] }, new Map())).toBe("Terminal");
  });
});

describe(paneName, () => {
  it("prefers the block's label, then its program", () => {
    const title = titleFrom({ command: "vim", path: "" }, "");

    expect(paneName("notes", title)).toBe("notes");
    expect(paneName(null, title)).toBe("vim");
    expect(paneName(null, undefined)).toBe("Terminal");
  });
});
