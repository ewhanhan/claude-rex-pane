import type { Theme } from "../shared/appearance.ts";
import { schemeFor } from "./core/color-scheme.ts";

export const cssColor = (color: string) =>
  color.startsWith("#") ? color : `#${color}`;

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
