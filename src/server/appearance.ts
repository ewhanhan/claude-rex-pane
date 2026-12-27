import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";

import { z } from "zod";

import type { Appearance, Theme } from "../shared/appearance.ts";
import { displayP3Schema, toHex } from "./color.ts";

const DOMAIN = "com.superlogical.rex";

const THEMES =
  "Rex.app/Contents/Resources/SuperUI_SuperDesignTokens.bundle/Contents/Resources/themes.json";

const color = displayP3Schema.transform(toHex);

const channels = z
  .string()
  .regex(/^\d+ \d+ \d+$/u)
  .transform((value) => `rgb(${value})`);

const rexTheme = z
  .object({
    appearance: z.enum(["dark", "light"]),
    cssVariables: z.object({
      "--super-accent-solid": channels,
      "--super-border": channels,
      "--super-text-secondary": channels,
    }),
    id: z.string(),
    palette: z.array(color),
    source: z.object({
      ansi: z.array(z.string()),
      background: z.string(),
      cursor: z.string(),
      cursorText: z.string(),
      foreground: z.string(),
      selectionBackground: z.string(),
      selectionForeground: z.string(),
    }),
  })
  .transform(({ appearance, cssVariables, id, palette, source }) => {
    const { ansi, ...colors } = source;

    const theme: Theme = {
      ...colors,
      accent: cssVariables["--super-accent-solid"],
      border: cssVariables["--super-border"],
      mutedText: cssVariables["--super-text-secondary"],
      palette: [...ansi, ...palette.slice(ansi.length)],
      scheme: appearance,
    };

    return { id, theme };
  });

const rexThemes = z.array(rexTheme.nullable().catch(null));

/** Reads the themes in Rex's `themes.json`, and skips one it can't read. */
export const parseThemes = (json: string) => {
  const themes = rexThemes.parse(JSON.parse(json));

  return new Map(
    themes.filter((entry) => entry !== null).map(({ id, theme }) => [id, theme])
  );
};

const flag = z.enum(["0", "1"]).transform((value) => value === "1");

const settings = {
  appearance: z.enum(["dark", "light", "system"]).catch("system"),
  darkThemeID: z.string().catch(""),
  inactivePaneFadeMode: z.string().min(1).catch("both"),
  lightThemeID: z.string().catch(""),
  paneDensity: z.string().catch("comfortable"),
  paneHeaderVisibility: z.string().min(1).catch("always"),
  showsActivePaneBorder: flag.catch(true),
  terminalCellHeightPercent: z.coerce.number().catch(0),
  terminalCopyOnSelect: flag.catch(false),
  terminalCursorStyle: z.enum(["bar", "block", "underline"]).catch("block"),
  terminalCursorStyleForced: flag.catch(false),
  terminalFontName: z.string().min(1).catch("Menlo"),
  terminalFontPointSize: z.coerce.number().positive().catch(13),
} as const;

const readDefault = async (key: string) => {
  const child = spawn("/usr/bin/defaults", ["read", DOMAIN, key], {
    stdio: ["ignore", "pipe", "ignore"],
  });

  const [output] = await Promise.all([
    text(child.stdout),
    once(child, "close"),
  ]);

  return output.trim();
};

const readSetting = async <Schema extends z.ZodType>(
  name: string,
  schema: Schema
) => {
  try {
    return schema.parse(await readDefault(`Workspace.${name}`));
  } catch {
    return schema.parse("");
  }
};

const readThemes = async () => {
  const folders = ["/Applications", path.join(homedir(), "Applications")];

  const files = await Promise.allSettled(
    folders.map(
      async (folder) => await readFile(path.join(folder, THEMES), "utf-8")
    )
  );

  const found = files.find((file) => file.status === "fulfilled");

  try {
    return parseThemes(found?.value ?? "[]");
  } catch {
    return new Map<string, Theme>();
  }
};

export const readAppearance = async () => {
  const [
    themes,
    scheme,
    dark,
    light,
    fade,
    density,
    headers,
    hasActiveBorder,
    cellHeight,
    copyOnSelect,
    cursorStyle,
    isForced,
    family,
    size,
  ] = await Promise.all([
    readThemes(),
    readSetting("appearance", settings.appearance),
    readSetting("darkThemeID", settings.darkThemeID),
    readSetting("lightThemeID", settings.lightThemeID),
    readSetting("inactivePaneFadeMode", settings.inactivePaneFadeMode),
    readSetting("paneDensity", settings.paneDensity),
    readSetting("paneHeaderVisibility", settings.paneHeaderVisibility),
    readSetting("showsActivePaneBorder", settings.showsActivePaneBorder),
    readSetting(
      "terminalCellHeightPercent",
      settings.terminalCellHeightPercent
    ),
    readSetting("terminalCopyOnSelect", settings.terminalCopyOnSelect),
    readSetting("terminalCursorStyle", settings.terminalCursorStyle),
    readSetting(
      "terminalCursorStyleForced",
      settings.terminalCursorStyleForced
    ),
    readSetting("terminalFontName", settings.terminalFontName),
    readSetting("terminalFontPointSize", settings.terminalFontPointSize),
  ]);

  return {
    copyOnSelect,
    scheme,
    cursor: { isForced, style: cursorStyle },
    font: { family, size, lineHeight: 1 + cellHeight / 100 },
    panes: {
      hasActiveBorder,
      fadesInactive: fade !== "off" && fade !== "none",
      hasHeaders: headers === "always",
      isCompact: density === "compact",
    },
    themes: {
      dark: themes.get(dark) ?? null,
      light: themes.get(light) ?? null,
    },
  } satisfies Appearance;
};
