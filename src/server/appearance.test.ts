import { describe, expect, it } from "vite-plus/test";

import { parseThemes } from "./appearance.ts";

const themeNamed = (id: string) => ({
  id,
  appearance: "dark",
  cssVariables: {
    "--super-accent-solid": "1 2 3",
    "--super-border": "4 5 6",
    "--super-text-secondary": "7 8 9",
  },
  palette: Array.from({ length: 256 }, () => ({ blue: 1, green: 1, red: 1 })),
  source: {
    ansi: Array.from({ length: 16 }, () => "#101010"),
    background: "#272a38",
    cursor: "#f7f7ee",
    cursorText: "#272a38",
    foreground: "#f7f7ee",
    selectionBackground: "#44475a",
    selectionForeground: "#f7f7ee",
  },
});

const idsIn = (themes: readonly unknown[]) => [
  ...parseThemes(JSON.stringify(themes)).keys(),
];

describe(parseThemes, () => {
  it("reads a theme's colors", () => {
    const theme = parseThemes(JSON.stringify([themeNamed("one")])).get("one");

    expect(theme).toMatchObject({
      accent: "rgb(1 2 3)",
      background: "#272a38",
      scheme: "dark",
    });
    expect(theme?.palette).toHaveLength(256);
    expect(theme?.palette.slice(15, 17)).toStrictEqual(["#101010", "#ffffff"]);
  });

  it.each([
    { broken: { ...themeNamed("two"), appearance: "sepia" }, name: "new kind" },
    { broken: { ...themeNamed("two"), cssVariables: {} }, name: "no accent" },
    { broken: { id: "two" }, name: "only an id" },
    { broken: null, name: "nothing" },
  ])("skips a theme with $name and keeps the others", ({ broken }) => {
    expect(
      idsIn([themeNamed("one"), broken, themeNamed("three")])
    ).toStrictEqual(["one", "three"]);
  });
});
