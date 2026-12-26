import { describe, expect, it } from "vite-plus/test";

import type { Theme } from "../../shared/appearance.ts";
import { schemeFor, themeFor } from "./color-scheme.ts";

const theme = (scheme: "dark" | "light") =>
  ({
    scheme,
    accent: "",
    background: "",
    border: "",
    cursor: "",
    cursorText: "",
    foreground: "",
    mutedText: "",
    palette: [],
    selectionBackground: "",
    selectionForeground: "",
  }) satisfies Theme;

const themes = { dark: theme("dark"), light: theme("light") };

describe(themeFor, () => {
  it.each([
    { scheme: "dark", shown: "dark", systemIsDark: false },
    { scheme: "light", shown: "light", systemIsDark: true },
    { scheme: "system", shown: "dark", systemIsDark: true },
    { scheme: "system", shown: "light", systemIsDark: false },
  ] as const)(
    "shows the $shown theme for $scheme when the Mac is dark: $systemIsDark",
    ({ scheme, shown, systemIsDark }) => {
      expect(themeFor({ scheme, themes }, systemIsDark)?.scheme).toBe(shown);
    }
  );
});

describe(schemeFor, () => {
  it.each([
    { color: "#ffffff", scheme: "light" },
    { color: "fdf6e3", scheme: "light" },
    { color: "#1e1e2e", scheme: "dark" },
    { color: "not a color", scheme: "dark" },
  ])("treats $color as a $scheme background", ({ color, scheme }) => {
    expect(schemeFor(color)).toBe(scheme);
  });
});
