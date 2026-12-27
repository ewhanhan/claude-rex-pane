import type { Theme } from "../shared/appearance.ts";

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
