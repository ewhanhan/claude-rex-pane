import type { Remembered } from "../../shared/page-protocol.ts";

interface Memory {
  readonly recall: () => Promise<Remembered>;
  readonly remember: (id: string) => Promise<void>;
}

interface FinderOptions {
  readonly create: (key: string | null) => Promise<string>;
  readonly list: () => Promise<readonly string[]>;
  readonly memory: Memory;
  readonly untilSeen: () => Promise<void>;
}

/**
 * Finds the folder's own session, or creates one once the person can see the
 * pane. Rex answers a repeated key with the session that it made before, even
 * if that session has ended. The finder then creates one without a key.
 */
export const createSessionFinder = ({
  create,
  list,
  memory,
  untilSeen,
}: FinderOptions) => {
  let finding: Promise<string> | null = null;

  const look = async () => {
    const [{ id, key }, running] = await Promise.all([memory.recall(), list()]);

    return { key, running, own: running.find((each) => each === id) };
  };

  const findOrCreate = async () => {
    const before = await look();

    if (before.own !== undefined) {
      return before.own;
    }

    await untilSeen();

    const seen = await look();

    if (seen.own !== undefined) {
      return seen.own;
    }

    const first = await create(seen.key);
    const { running } = await look();
    const id = running.includes(first) ? first : await create(null);
    await memory.remember(id);

    return id;
  };

  const release = async (pending: Promise<string>) => {
    await Promise.allSettled([pending]);
    finding = null;
  };

  return async () => {
    if (finding === null) {
      finding = findOrCreate();
      void release(finding);
    }

    return await finding;
  };
};
