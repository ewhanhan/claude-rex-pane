import type { Theme } from "../shared/appearance.ts";

const HEX = /^#?(?<red>[\da-f]{2})(?<green>[\da-f]{2})(?<blue>[\da-f]{2})$/iu;
const LIGHT_LUMINANCE = 140;

export const cssColor = (color: string) =>
  color.startsWith("#") ? color : `#${color}`;

const schemeFor = (color: string) => {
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

export const toRexTheme = ({
  background,
  cursor,
  foreground,
  palette,
  scheme,
}: Theme) => ({
  background,
  cursor,
  foreground,
  scheme,
  palette: palette.map((color, index) => `${index}=${color}`),
});

export const applyTheme = (
  root: HTMLElement,
  { accent, border, mutedText, scheme, ...theme }: Theme
) => {
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--background", theme.background);
  root.style.setProperty("--foreground", theme.foreground);
  root.style.setProperty("--line", border);
  root.style.setProperty("--muted", mutedText);
  root.style.colorScheme = scheme;
};

export const followTheme = (
  root: HTMLElement,
  {
    background = "",
    foreground = "",
  }: { background?: string | undefined; foreground?: string | undefined }
) => {
  if (background !== "") {
    root.style.setProperty("--background", cssColor(background));
    root.style.colorScheme = schemeFor(background);
  }

  if (foreground !== "") {
    root.style.setProperty("--foreground", cssColor(foreground));
  }
};
