import type { IUnicodeVersionProvider } from "@xterm/xterm";
import { eastAsianWidth } from "get-east-asian-width";

const OTHER = 0;
const KEYCAP = 1;
const PICTURE = 2;
const PERSON = 3;
const SKIN_TONE = 4;
const FLAG_HALF = 5;
const JOINER = 6;
const LETTER = 7;
const LINKER = 8;
const SPACING_MARK = 9;

const EMOJI_STYLE = 0xfe_0f;
const ZERO_WIDTH_JOINER = 0x20_0d;
const ASCII_END = 0x7f;
const CODEPOINTS = 0x11_00_00;

const KINDS = [
  { kind: FLAG_HALF, pattern: /^\p{Regional_Indicator}$/u },
  { kind: PERSON, pattern: /^\p{Emoji_Modifier_Base}$/u },
  { kind: SKIN_TONE, pattern: /^\p{Emoji_Modifier}$/u },
  { kind: PICTURE, pattern: /^(?=\p{Emoji})\p{Extended_Pictographic}$/u },
  {
    kind: LINKER,
    pattern:
      /^[\u094D\u09CD\u0ACD\u0B4D\u0C4D\u0D4D\u1039\u17D2\u1B44\uA9C0]$/u,
  },
  {
    kind: LETTER,
    pattern:
      /^[\u0915-\u0939\u0958-\u095F\u0978-\u097F\u0995-\u09B9\u09DC-\u09DF\u09F0\u09F1\u0A95-\u0AB9\u0AF9\u0B15-\u0B39\u0B5C-\u0B5F\u0B71\u0C15-\u0C39\u0C58-\u0C5A\u0D15-\u0D3A]$/u,
  },
  {
    kind: LETTER,
    pattern:
      /^(?=\p{Lo})[\p{Script=Bali}\p{Script=Java}\p{Script=Khmr}\p{Script=Mymr}]$/u,
  },
  {
    kind: SPACING_MARK,
    pattern:
      /^(?![\u102B\u102C\u1038\u1062-\u1083\u1087-\u109C\uAA7B\uAA7D])[\p{Mc}\u0E33\u0EB3]$/u,
  },
];

const NO_WIDTH =
  /^(?!\u00AD)[\p{Mn}\p{Me}\p{Default_Ignorable_Code_Point}\u1160-\u11FF\u2028\u2029\uD7B0-\uD7FF]$/u;

interface Character {
  readonly kind: number;
  readonly width: 0 | 1 | 2;
}

const widthOf = (codepoint: number, text: string, kind: number) => {
  if (kind === FLAG_HALF) {
    return 2;
  }

  return NO_WIDTH.test(text) ? 0 : eastAsianWidth(codepoint);
};

const describe = (codepoint: number) => {
  const text = String.fromCodePoint(codepoint);
  const kind = KINDS.find(({ pattern }) => pattern.test(text))?.kind ?? OTHER;

  return { kind, width: widthOf(codepoint, text, kind) } satisfies Character;
};

const pack = ({ kind, width }: { kind: number; width: number }) =>
  kind * 8 + width * 2;

const unpack = (properties: number) => ({
  kind: Math.trunc(properties / 8),
  width: Math.trunc(properties / 2) % 4,
});

const NARROW = pack({ kind: OTHER, width: 1 });
const NARROW_KEYCAP = pack({ kind: KEYCAP, width: 1 });

const startsKeycap = (codepoint: number) =>
  (codepoint >= 0x30 && codepoint <= 0x39) ||
  codepoint === 0x23 ||
  codepoint === 0x2a;

const known = new Uint8Array(CODEPOINTS);

const propertiesOf = (codepoint: number) => {
  const stored = known[codepoint] ?? 0;

  if (stored > 0) {
    return stored - 1;
  }

  const properties = pack(describe(codepoint));
  known[codepoint] = properties + 1;

  return properties;
};

const canJoin = (properties: number) => properties % 8 === 0 || properties >= 8;

const isPicture = (kind: number) => kind === PICTURE || kind === PERSON;

const CONTINUED_BY = new Map([
  [FLAG_HALF, [FLAG_HALF]],
  [JOINER, [PERSON, PICTURE]],
  [LINKER, [LETTER]],
  [PERSON, [SKIN_TONE]],
]);

const KIND_WHEN_JOINED = new Map([
  [FLAG_HALF, OTHER],
  [SKIN_TONE, PICTURE],
]);

const isContinued = (before: number, kind: number) =>
  kind === SPACING_MARK ||
  kind === LINKER ||
  CONTINUED_BY.get(before)?.includes(kind) === true;

const kindAfterMark = (before: number, codepoint: number, kind: number) => {
  if (kind === LINKER || before === LINKER) {
    return LINKER;
  }

  if (isPicture(before)) {
    return codepoint === ZERO_WIDTH_JOINER ? JOINER : PICTURE;
  }

  return OTHER;
};

const join = (codepoint: number, own: number, preceding: number) => {
  const { kind, width } = unpack(own);
  const before = unpack(preceding);

  if (codepoint === EMOJI_STYLE) {
    const isEmoji = isPicture(before.kind) || before.kind === KEYCAP;

    return isEmoji ? { kind: PICTURE, width: 2 } : before;
  }

  if (width === 0) {
    return {
      kind: kindAfterMark(before.kind, codepoint, kind),
      width: before.width,
    };
  }

  if (!isContinued(before.kind, kind)) {
    return null;
  }

  return { kind: KIND_WHEN_JOINED.get(kind) ?? kind, width: 2 };
};

/**
 * Gives each character the width that Rex gives it. Rex measures whole
 * characters, so an emoji or a syllable made of several code points takes two
 * columns. The official grapheme addon isn't used, because it gives Hindi, Thai,
 * and invisible characters another width than Rex does.
 *
 * xterm.js passes the result for one code point back as `preceding` for the
 * next. The lowest bit says that the code point joins the one before it, the
 * next two bits are the width, and the rest is free for `kind`.
 */
export const rexWidths: IUnicodeVersionProvider = {
  charProperties: (codepoint, preceding) => {
    if (codepoint < ASCII_END) {
      return startsKeycap(codepoint) ? NARROW_KEYCAP : NARROW;
    }

    const own = propertiesOf(codepoint);

    if (preceding % 8 < 2 || !canJoin(own)) {
      return own;
    }

    const joined = join(codepoint, own, preceding);

    return joined === null ? own : pack(joined) + 1;
  },
  version: "rex",
  wcwidth: (codepoint) => describe(codepoint).width,
};
