import { describe, expect, it } from "vite-plus/test";

import { addressFor, greetingFor } from "./page-protocol.ts";

const decode = (text: string) => decodeURIComponent(text.replaceAll("+", " "));

const fieldsOf = (address: string) =>
  Object.fromEntries(
    address
      .slice(address.indexOf("#") + 1)
      .split("&")
      .map((field) => {
        const [name = "", value = ""] = field.split("=");

        return [name, decode(value)] as const;
      })
  );

describe(addressFor, () => {
  it.each(["/work/app", "/a b/c&d=e#f", "/1+1/100%25", "/é/日本/·"])(
    "keeps the folder %s whole",
    (cwd) => {
      const greeting = greetingFor("http://rex.localhost:5001", "a-b_c");
      const address = addressFor(greeting, { cwd, label: "Claude · app" });

      expect(address).toMatch(/^http:\/\/rex\.localhost:5001\/#/u);
      expect(fieldsOf(address)).toStrictEqual({
        cwd,
        label: "Claude · app",
        token: "a-b_c",
      });
    }
  );
});
