import { rememberedSchema, ROUTES } from "../shared/page-protocol.ts";

export const createMemory = (cwd: string, token: string) => {
  const address = (values: Readonly<Record<string, string>> = {}) =>
    `${ROUTES.session}?${new URLSearchParams({ cwd, token, ...values }).toString()}`;

  return {
    recall: async () => {
      const response = await fetch(address());

      return rememberedSchema.parse(await response.json());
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
