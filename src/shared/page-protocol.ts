import { z } from "zod/mini";

export const ROUTES = {
  appearance: "/appearance.json",
  control: "/api/control",
  data: "/api/data",
  session: "/session",
} as const;

/** The one line that the page server prints, once it can be reached. */
export const greetingSchema = z.object({ url: z.string() });

/** What the page server knows about a folder's session. */
export const rememberedSchema = z.object({
  id: z.nullable(z.string()),
  key: z.string(),
});

export type Greeting = z.infer<typeof greetingSchema>;

export type Remembered = z.infer<typeof rememberedSchema>;

interface Place {
  readonly cwd: string;
  readonly label: string;
}

/** The fields after the `#` of the page's address. */
export type AddressField = keyof Place | "token";

export const greetingFor = (origin: string, token: string) =>
  ({
    url: `${origin}/#token=${encodeURIComponent(token)}`,
  }) satisfies Greeting;

export const addressFor = ({ url }: Greeting, { cwd, label }: Place) =>
  `${url}&cwd=${encodeURIComponent(cwd)}&label=${encodeURIComponent(label)}`;
