import { describe, expect, it } from "vite-plus/test";

import { readMouseReport } from "./mouse.ts";

const at = { mods: "", x: 119, y: 3 };

describe(readMouseReport, () => {
  it.each([
    { action: "press", button: "left", name: "a press", report: " \u0098$" },
    {
      action: "press",
      button: "right",
      name: "a right press",
      report: '"\u0098$',
    },
    {
      action: "release",
      button: "unknown",
      name: "a release",
      report: "#\u0098$",
    },
    { action: "motion", button: "left", name: "a drag", report: "@\u0098$" },
    {
      action: "motion",
      button: "unknown",
      name: "a hover",
      report: "C\u0098$",
    },
  ])("reads $name", ({ action, button, report }) => {
    expect(readMouseReport(`\u001B[M${report}`)).toStrictEqual({
      payload: { ...at, action, button },
      type: "mouse",
    });
  });

  it.each([
    { delta: -1, name: "up", report: "`\u0098$" },
    { delta: 1, name: "down", report: "a\u0098$" },
  ])("reads the wheel going $name", ({ delta, report }) => {
    expect(readMouseReport(`\u001B[M${report}`)).toStrictEqual({
      payload: { ...at, delta_mode: "line", delta_y: delta },
      type: "wheel",
    });
  });

  it("reads the modifier keys", () => {
    expect(readMouseReport("\u001B[M<\u0098$").payload.mods).toBe(
      "shift+alt+ctrl"
    );
  });

  it("reads the last column that the format can hold", () => {
    expect(readMouseReport("\u001B[M \u00FF!").payload).toMatchObject({
      x: 222,
      y: 0,
    });
  });
});
