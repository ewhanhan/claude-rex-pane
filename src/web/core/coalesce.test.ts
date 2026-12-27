import { describe, expect, it } from "vite-plus/test";

import { coalesce } from "./coalesce.ts";

const createWorld = () => {
  const runs: PromiseWithResolvers<null>[] = [];
  const started: PromiseWithResolvers<null>[] = [Promise.withResolvers()];

  const refresh = coalesce(async () => {
    const run = Promise.withResolvers<null>();
    runs.push(run);
    started.at(-1)?.resolve(null);
    started.push(Promise.withResolvers());
    await run.promise;
  });

  return {
    refresh,
    runs,
    finish: async (index: number) => {
      runs[index]?.resolve(null);
      await started[index + 1]?.promise;
    },
  };
};

describe(coalesce, () => {
  it("runs at once, and once more for any calls during the run", async () => {
    const { finish, refresh, runs } = createWorld();
    refresh();

    expect(runs).toHaveLength(1);

    refresh();
    refresh();

    expect(runs).toHaveLength(1);

    await finish(0);

    expect(runs).toHaveLength(2);
  });

  it("runs again for a call during the second run", async () => {
    const { finish, refresh, runs } = createWorld();
    refresh();
    refresh();
    await finish(0);
    refresh();
    await finish(1);

    expect(runs).toHaveLength(3);
  });
});
