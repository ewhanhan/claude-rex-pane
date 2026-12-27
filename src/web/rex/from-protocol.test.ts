import { describe, expect, it } from "vite-plus/test";

import type { Layer, RexWindow, SessionView } from "../api.ts";
import { processFrom, sessionFrom } from "./from-protocol.ts";

const tiled: Layer = {
  blocks: [{ block_id: "a" }, { block_id: "b", creator_name: "com.other" }],
  kind: "tiled",
  layout: {
    rect: [0, 0, 1, 1],
    split: {
      after: {
        rect: [0.5, 0, 0.5, 1],
        split: {
          after: { block_id: "c", rect: [0.5, 0.5, 0.5, 0.5] },
          before: { block_id: "b", rect: [0.5, 0, 0.5, 0.5] },
        },
      },
      before: { block_id: "a", rect: [0, 0, 0.5, 1] },
    },
  },
};

const floating: Layer = {
  blocks: [
    {
      block_id: "f",
      creator_name: "com.superlogical.terminal",
      label: "notes",
    },
  ],
  kind: "floating",
  layout: { block_id: "f", rect: [0.2, 0.2, 0.6, 0.6] },
};

const viewWith = (...windows: readonly RexWindow[]) =>
  ({
    active_window_id: "w",
    revision: 3,
    session_id: "s",
    windows: [...windows],
  }) satisfies SessionView;

const tabFrom = (extra: Partial<RexWindow>) =>
  sessionFrom(viewWith({ window_id: "w", ...extra })).tabs[0];

describe(sessionFrom, () => {
  it("lists the blocks of a split layout from first to last", () => {
    expect(tabFrom({ layers: [tiled] })?.layers).toStrictEqual([
      {
        blockIds: ["a", "b"],
        isFloating: false,
        leaves: [
          { blockId: "a", isTerminal: true, label: null, rect: [0, 0, 0.5, 1] },
          {
            blockId: "b",
            isTerminal: false,
            label: null,
            rect: [0.5, 0, 0.5, 0.5],
          },
          {
            blockId: "c",
            isTerminal: true,
            label: null,
            rect: [0.5, 0.5, 0.5, 0.5],
          },
        ],
      },
    ]);
  });

  it("keeps the label of a floating block", () => {
    expect(tabFrom({ layers: [floating] })?.layers).toStrictEqual([
      {
        blockIds: ["f"],
        isFloating: true,
        leaves: [
          {
            blockId: "f",
            isTerminal: true,
            label: "notes",
            rect: [0.2, 0.2, 0.6, 0.6],
          },
        ],
      },
    ]);
  });

  it("keeps the blocks of a layer that shows nothing", () => {
    const layers = [
      { ...floating, state: "minimized" },
      { ...floating, layout: null },
    ];

    expect(tabFrom({ layers })?.layers).toStrictEqual([
      { blockIds: ["f"], isFloating: true, leaves: [] },
      { blockIds: ["f"], isFloating: true, leaves: [] },
    ]);
  });

  it("leaves out Rex's own zoom", () => {
    const zoomed = { tiled_zoomed_block_id: "a", zoomed_block_id: "a" };

    expect(tabFrom({ layers: [tiled], ...zoomed })).toStrictEqual(
      tabFrom({ layers: [tiled] })
    );
  });

  it("fills in what Rex leaves out", () => {
    expect(sessionFrom({ revision: 1, session_id: "s" })).toStrictEqual({
      activeTabId: null,
      id: "s",
      revision: 1,
      tabs: [],
    });
    expect(tabFrom({})).toStrictEqual({
      focusedId: null,
      id: "w",
      label: null,
      layers: [],
    });
    expect(
      tabFrom({ layers: [{ blocks: null, kind: "tiled" }] })?.layers
    ).toStrictEqual([{ blockIds: [], isFloating: false, leaves: [] }]);
  });

  it.each([
    { given: "deploy", label: "deploy" },
    { given: "", label: null },
    { given: "Window 89abcdef", label: null },
    { given: "Window 1", label: "Window 1" },
  ])("reads the name $given as $label", ({ given, label }) => {
    const window = { label: given, window_id: "window:0123456789abcdef" };

    expect(sessionFrom(viewWith(window)).tabs[0]?.label).toBe(label);
  });
});

describe(processFrom, () => {
  const shell = { argv0: "-zsh", cwd: "/work", name: "zsh" };

  it("prefers the running command to the shell that started it", () => {
    const vim = { argv0: "/opt/bin/nvim", cwd: "/work/app", name: "nvim" };

    expect(
      processFrom({ child: shell, foreground: vim, home: "/Users/ada" })
    ).toStrictEqual({
      command: "/opt/bin/nvim",
      home: "/Users/ada",
      path: "/work/app",
    });
  });

  it("describes the shell when nothing else runs", () => {
    expect(processFrom({ child: shell, foreground: null })).toStrictEqual({
      command: "-zsh",
      home: null,
      path: "/work",
    });
  });

  it("prefers a script to its interpreter, and skips empty names", () => {
    const script = { argv0: "node", name: "node", script: "/work/serve.js" };
    const unnamed = { argv0: "", name: "top", script: "" };

    expect(processFrom({ foreground: script }).command).toBe("/work/serve.js");
    expect(processFrom({ foreground: unnamed }).command).toBe("top");
  });

  it("is empty when Rex reports no process", () => {
    expect(processFrom({})).toStrictEqual({
      command: "",
      home: null,
      path: "",
    });
  });
});
