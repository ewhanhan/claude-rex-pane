import ultraciteFmt from "ultracite/oxfmt";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import { selectJsPlugins } from "ultracite/oxlint/js-plugins";
import landmines from "ultracite/oxlint/landmines";
import vitest from "ultracite/oxlint/vitest";
import { defineConfig } from "vite-plus";

const generated = [
  "bench/build/**",
  "plugin/.claude-plugin/types/**",
  "plugin/hooks/register.js",
  "plugin/page/**",
  "plugin/server.js",
];

const bundle = {
  clean: false,
  deps: { alwaysBundle: /^zod/u },
  dts: false,
  outExtensions: () => ({ js: ".js" }),
  platform: "node",
} as const;

export default defineConfig({
  root: "src/web",
  build: { outDir: "../../plugin/page", emptyOutDir: true, target: "esnext" },
  pack: [
    { ...bundle, entry: ["src/mod/register.ts"], outDir: "plugin/hooks" },
    { ...bundle, entry: ["src/server/server.ts"], outDir: "plugin" },
  ],
  lint: {
    extends: [core, vitest, antiSlop, landmines, selectJsPlugins(["sonarjs"])],
    env: { browser: true, node: true },
    ignorePatterns: [...core.ignorePatterns, ...generated],
    options: { typeAware: true, typeCheck: true },
    overrides: [
      {
        files: ["src/web/core/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: [
                    "../**",
                    "!../../shared/*",
                    "@xterm/*",
                    "zod",
                    "zod/*",
                  ],
                  message:
                    "core takes plain data. Convert it first, or pass it in.",
                },
              ],
            },
          ],
        },
      },
      {
        files: ["src/web/rex/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: [
                    "../**",
                    "!../../shared/*",
                    "!../api.ts",
                    "!../core/*",
                    "@xterm/*",
                  ],
                  message:
                    "rex must not know the terminal or the page's controls.",
                },
              ],
            },
          ],
        },
      },
    ],
  },
  fmt: {
    ...ultraciteFmt,
    ignorePatterns: [...ultraciteFmt.ignorePatterns, ...generated],
  },
  test: { root: ".", include: ["src/**/*.test.ts"] },
});
