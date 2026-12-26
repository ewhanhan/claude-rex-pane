import { z } from "zod";

const recalled = z.object({ id: z.string().nullable(), key: z.string() });

export const createMemory = (cwd: string, token: string) => {
  const address = (values: Readonly<Record<string, string>> = {}) =>
    `/session?${new URLSearchParams({ cwd, token, ...values }).toString()}`;

  return {
    recall: async () => {
      const response = await fetch(address());

      return recalled.parse(await response.json());
    },
    remember: async (id: string) => {
      const { ok } = await fetch(address({ id }), { method: "PUT" });

      if (!ok) {
        throw new Error(
          "Rex can't remember this session. Closing the pane may lose it."
        );
      }
    },
  };
};

export type Memory = ReturnType<typeof createMemory>;
