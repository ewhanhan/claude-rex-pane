import { z } from "zod";

const themeSchema = z.object({
  accent: z.string(),
  background: z.string(),
  border: z.string(),
  cursor: z.string(),
  cursorText: z.string(),
  foreground: z.string(),
  mutedText: z.string(),
  palette: z.array(z.string()),
  scheme: z.enum(["dark", "light"]),
  selectionBackground: z.string(),
  selectionForeground: z.string(),
});

export type Theme = z.infer<typeof themeSchema>;

export const appearanceSchema = z.object({
  copyOnSelect: z.boolean(),
  cursor: z.object({
    isForced: z.boolean(),
    style: z.enum(["bar", "block", "underline"]),
  }),
  font: z.object({
    family: z.string(),
    lineHeight: z.number(),
    size: z.number(),
  }),
  panes: z.object({
    fadesInactive: z.boolean(),
    hasActiveBorder: z.boolean(),
    hasHeaders: z.boolean(),
    isCompact: z.boolean(),
  }),
  scheme: z.enum(["dark", "light", "system"]),
  themes: z.object({
    dark: themeSchema.nullable(),
    light: themeSchema.nullable(),
  }),
});

export type Appearance = z.infer<typeof appearanceSchema>;
