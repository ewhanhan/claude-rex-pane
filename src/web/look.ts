import { appearanceSchema } from "../shared/appearance.ts";
import { ROUTES } from "../shared/page-protocol.ts";
import { find } from "./ui/dom.ts";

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
