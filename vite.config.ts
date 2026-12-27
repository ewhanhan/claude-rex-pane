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

const onlyShared = ["../**", "!../../shared/*"];

const unsafeHtml = [
  "innerHTML",
  "outerHTML",
  "insertAdjacentHTML",
  "setHTMLUnsafe",
].map((property) => ({
  message: "Build elements, or set textContent.",
  property,
}));

const copyAnyText =
  "let l=Object.keys(t._combined);for(let a=0;a<l.length;a++){let u=parseInt(l[a],10);u>=e&&(this._combined[u-e+i]=t._combined[u])}";

const copyOwnText =
  "for(let[a,u]of Object.entries(t._combined))+a>=e&&+a<e+r&&(this._combined[+a-e+i]=u)";

const xtermResizeFix = {
  name: "xterm-resize-fix",
  transform: {
    filter: { id: /@xterm\/xterm\/lib\/xterm\.mjs$/u },
    handler: (code: string) => {
      if (!code.includes(copyAnyText)) {
        throw new Error(
          "xterm.js changed. See issue 28 in REMAINING-ISSUES.md to check if this fix is still needed."
        );
      }

      return { code: code.replace(copyAnyText, copyOwnText), map: null };
    },
  },
};

export default defineConfig({
  root: "src/web",
  build: { outDir: "../../plugin/page", emptyOutDir: true, target: "esnext" },
  plugins: [xtermResizeFix],
  pack: [
    { ...bundle, entry: ["src/mod/register.ts"], outDir: "plugin/hooks" },
    { ...bundle, entry: ["src/server/server.ts"], outDir: "plugin" },
  ],
  lint: {
    extends: [core, vitest, antiSlop, landmines, selectJsPlugins(["sonarjs"])],
    env: { browser: true, node: true },
    ignorePatterns: [...core.ignorePatterns, ...generated],
    options: { typeAware: true, typeCheck: true },
    categories: {
      correctness: "error",
      nursery: "error",
      pedantic: "error",
      perf: "error",
      restriction: "error",
      style: "error",
      suspicious: "error",
    },
    rules: {
      "no-restricted-properties": ["error", ...unsafeHtml],
      "no-undef": "off",
      "node/no-sync": "error",
    },
    overrides: [
      {
        files: ["src/web/feed.ts"],
        rules: { "typescript/no-unnecessary-condition": "off" },
      },
      {
        files: ["src/{mod,server,shared,web}/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: [
                    "**/bench/**",
                    "**/mod/**",
                    "**/server/**",
                    "**/web/**",
                  ],
                  message: "The programs share code only through src/shared.",
                },
              ],
            },
          ],
        },
      },
      {
        files: ["src/web/core/**"],
        rules: {
          "no-restricted-globals": [
            "error",
            { message: "Pass the time in.", name: "Date" },
          ],
          "no-restricted-properties": [
            "error",
            {
              message: "Pass the value in.",
              object: "Math",
              property: "random",
            },
          ],
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: [...onlyShared, "@xterm/*", "zod", "zod/*"],
                  message:
                    "core takes plain data. Convert it first, or pass it in.",
                },
              ],
            },
          ],
        },
      },
      {
        files: ["src/web/ui/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: [
                    ...onlyShared,
                    "!../core/*",
                    "@xterm/*",
                    "zod",
                    "zod/*",
                  ],
                  message: "ui must not know Rex or the terminal.",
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
                    ...onlyShared,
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
  test: {
    root: ".",
    include: ["src/**/*.test.ts"],
    alias: { "@xterm/xterm": "@xterm/xterm/lib/xterm.mjs" },
    server: { deps: { inline: ["@xterm/xterm"] } },
  },
});
