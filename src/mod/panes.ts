import { z } from "zod/mini";

const browserSchema = z.object({
  tabs: z.array(
    z.object({
      isActive: z.optional(z.boolean()),
      origin: z.nullish(z.string()),
      tabId: z.string(),
    })
  ),
});

const layoutSchema = z.object({
  tabs: z.optional(
    z.array(
      z.object({
        out_of_sight: z.optional(z.boolean()),
        shown: z.optional(z.boolean()),
        tab_id: z.optional(z.string()),
      })
    )
  ),
});

const JSON_TOKEN = /"(?:[^"\\]|\\.)*"|[[\]{}]/gu;

const jsonPart = (text: string) => {
  const start = text.search(/[[{]/u);
  let depth = 0;

  for (const { 0: token, index } of text.slice(start).matchAll(JSON_TOKEN)) {
    if (token === "{" || token === "[") {
      depth += 1;
    } else if (token === "}" || token === "]") {
      depth -= 1;
    }

    if (depth === 0) {
      return text.slice(start, start + index + 1);
    }
  }

  return text;
};

export const readBrowserTabs = (text: string) =>
  browserSchema.parse(JSON.parse(jsonPart(text))).tabs;

export const isTabShown = (text: string, tabId: string) => {
  const { tabs } = layoutSchema.parse(JSON.parse(jsonPart(text)));

  return (
    tabs?.some(
      (tab) =>
        tab.tab_id === tabId && tab.shown === true && tab.out_of_sight !== true
    ) ?? false
  );
};
