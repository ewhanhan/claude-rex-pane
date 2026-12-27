import type { Appearance } from "../../shared/appearance.ts";

const HEX = /^#?(?<red>[\da-f]{2})(?<green>[\da-f]{2})(?<blue>[\da-f]{2})$/iu;
const LIGHT_LUMINANCE = 140;

export const cssColor = (color: string) =>
  color.startsWith("#") ? color : `#${color}`;

export const schemeFor = (color: string) => {
  const channels = HEX.exec(color)?.groups;

  if (channels === undefined) {
    return "dark";
  }

  const luminance =
    0.2126 * Number.parseInt(channels["red"] ?? "0", 16) +
    0.7152 * Number.parseInt(channels["green"] ?? "0", 16) +
    0.0722 * Number.parseInt(channels["blue"] ?? "0", 16);

  return luminance > LIGHT_LUMINANCE ? "light" : "dark";
};

export const themeFor = (
  { scheme, themes }: Pick<Appearance, "scheme" | "themes">,
  systemIsDark: boolean
) => {
  const isDark = scheme === "system" ? systemIsDark : scheme === "dark";

  return isDark ? themes.dark : themes.light;
};
