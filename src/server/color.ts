import { z } from "zod";

export const displayP3Schema = z.object({
  blue: z.number(),
  green: z.number(),
  red: z.number(),
});

export type DisplayP3 = z.infer<typeof displayP3Schema>;

const LINEAR_LIMIT = 0.04045;
const ENCODED_LIMIT = 0.0031308;
const CHANNEL_MAX = 255;

const P3_TO_SRGB = [
  [1.2249402, -0.2249402, 0],
  [-0.0420569, 1.0420569, 0],
  [-0.0196376, -0.078636, 1.0982736],
] as const;

const toLinear = (channel: number) =>
  channel <= LINEAR_LIMIT
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;

const toEncoded = (channel: number) =>
  channel <= ENCODED_LIMIT
    ? channel * 12.92
    : 1.055 * channel ** (1 / 2.4) - 0.055;

const toByte = (channel: number) => {
  const clipped = Math.min(1, Math.max(0, channel));

  return Math.round(toEncoded(clipped) * CHANNEL_MAX)
    .toString(16)
    .padStart(2, "0");
};

export const toHex = ({ blue, green, red }: DisplayP3) => {
  const linear = [toLinear(red), toLinear(green), toLinear(blue)] as const;

  const channels = P3_TO_SRGB.map(
    ([fromRed, fromGreen, fromBlue]) =>
      fromRed * linear[0] + fromGreen * linear[1] + fromBlue * linear[2]
  );

  return `#${channels.map(toByte).join("")}`;
};
