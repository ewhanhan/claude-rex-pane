import { describe, expect, it } from "vite-plus/test";

import { isTabShown, readBrowserTabs } from "./panes.ts";

describe(readBrowserTabs, () => {
  it("reads the app's answer while the Browser pane is closed", () => {
    const text = `{
  "browserOpen": false,
  "tabs": []
}
The Browser pane isn't open yet, so there are no tabs. Call preview_start or navigate with {"url": "https://…"} to open it.`;

    expect(readBrowserTabs(text)).toStrictEqual([]);
  });

  it("is not confused by brackets inside the data's own text", () => {
    const tabs = [{ origin: 'a "]}" b', tabId: "odd" }];
    const text = `${JSON.stringify({ tabs })} and a note [1].`;

    expect(readBrowserTabs(text)).toStrictEqual(tabs);
  });
});

interface PreviewTab {
  readonly out_of_sight?: boolean;
  readonly shown: boolean;
}

const layout = (tab: PreviewTab) =>
  JSON.stringify({ tabs: [{ pane: "preview", tab_id: "seed", ...tab }] });

describe(isTabShown, () => {
  it("is true only for the tab in front", () => {
    expect(isTabShown(layout({ shown: true }), "seed")).toBeTruthy();
    expect(isTabShown(layout({ shown: true }), "tab-1")).toBeFalsy();
    expect(isTabShown(layout({ shown: false }), "seed")).toBeFalsy();
  });

  it("is false for a tab in a minimized window", () => {
    const text = layout({ out_of_sight: true, shown: true });

    expect(isTabShown(text, "seed")).toBeFalsy();
  });

  it("is false while the session is off screen", () => {
    const text = `This session isn't open in any window right now.
{"views":[],"open_panes":[]}`;

    expect(isTabShown(text, "seed")).toBeFalsy();
  });
});
