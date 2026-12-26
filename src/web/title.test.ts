import { describe, expect, it } from "vite-plus/test";

import { titleFrom } from "./title.ts";

const HOME = "/Users/ada";

describe(titleFrom, () => {
  it("names a login shell at home the way Rex does", () => {
    const shell = { argv0: "-zsh", cwd: HOME, name: "zsh" };

    expect(titleFrom({ child: shell }, HOME)).toStrictEqual({
      folder: "~",
      path: HOME,
      program: "zsh",
    });
  });

  it("prefers the running command to the shell that started it", () => {
    const shell = { cwd: HOME, name: "zsh" };

    const vim = {
      argv0: "/opt/bin/nvim",
      cwd: `${HOME}/dev/app`,
      name: "nvim",
    };

    expect(titleFrom({ child: shell, foreground: vim }, HOME)).toStrictEqual({
      folder: "~/dev/app",
      path: `${HOME}/dev/app`,
      program: "nvim",
    });
  });

  it("shows a folder outside home in full", () => {
    const shell = { cwd: "/Users/adam", name: "zsh" };

    expect(titleFrom({ child: shell }, HOME).folder).toBe("/Users/adam");
  });

  it("leaves both parts empty when Rex reports no process", () => {
    expect(titleFrom({}, "")).toStrictEqual({
      folder: "",
      path: "",
      program: "",
    });
  });
});
