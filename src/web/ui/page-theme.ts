import type { Appearance, Theme } from "../../shared/appearance.ts";
import { cssColor, schemeFor, themeFor } from "../core/color-scheme.ts";

const root = document.documentElement;

const applyTheme = ({ accent, border, mutedText, scheme, ...theme }: Theme) => {
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--background", theme.background);
  root.style.setProperty("--foreground", theme.foreground);
  root.style.setProperty("--line", border);
  root.style.setProperty("--muted", mutedText);
  root.style.colorScheme = scheme;
};

/** Takes the colors that a program in the terminal asked for. */
export const followTheme = ({
  background = "",
  foreground = "",
}: {
  background?: string | undefined;
  foreground?: string | undefined;
}) => {
  if (background !== "") {
    root.style.setProperty("--background", cssColor(background));
    root.style.colorScheme = schemeFor(background);
  }

  if (foreground !== "") {
    root.style.setProperty("--foreground", cssColor(foreground));
  }
};

/**
 * Makes the page look like Rex, and returns the theme for the terminals. The
 * page loads again when the system changes between light and dark.
 */
export const showAppearance = (appearance: Appearance) => {
  const { fadesInactive, hasActiveBorder, hasHeaders, isCompact } =
    appearance.panes;

  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const theme = themeFor(appearance, systemDark.matches);
  root.classList.toggle("compact", isCompact);
  root.classList.toggle("fades-inactive", fadesInactive);
  root.classList.toggle("has-active-border", hasActiveBorder);
  root.classList.toggle("has-headers", hasHeaders);

  if (theme !== null) {
    applyTheme(theme);
  }

  if (appearance.scheme === "system") {
    systemDark.addEventListener("change", () => {
      location.reload();
    });
  }

  return theme;
};
