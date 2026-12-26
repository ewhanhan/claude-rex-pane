import { appearanceSchema } from "../shared/appearance.ts";
import type { Appearance } from "../shared/appearance.ts";
import { ROUTES } from "../shared/page-protocol.ts";
import { find } from "./dom.ts";

const RECHECK_MS = 1000;

export const loadAppearance = () => {
  const text = find("#appearance", HTMLScriptElement).textContent;

  setTimeout(() => {
    void reloadOnNewAppearance(text);
  }, RECHECK_MS);

  return appearanceSchema.parse(JSON.parse(text));
};

const reloadOnNewAppearance = async (shown: string) => {
  const response = await fetch(ROUTES.appearance);

  if (response.ok && (await response.text()) !== shown) {
    location.reload();
  }
};

export const themeFor = (
  { scheme, themes }: Pick<Appearance, "scheme" | "themes">,
  systemIsDark: boolean
) => {
  const isDark = scheme === "system" ? systemIsDark : scheme === "dark";

  return isDark ? themes.dark : themes.light;
};
