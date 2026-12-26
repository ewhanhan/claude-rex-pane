const TICKET = 0x01;
const RESUME = 0x02;
const WELCOME = 0x81;
const TOKEN_AT = 1;
const TOKEN_END = 17;
const NONCE_AT = 24;
const RESUME_LENGTH = 25;
const WELCOME_LENGTH = 32;

interface Position {
  readonly received: number;
  readonly token: Uint8Array;
}

export const ticketHello = (ticket: Uint8Array) =>
  Uint8Array.of(TICKET, ...ticket);

export const resumeHello = ({ received, token }: Position) => {
  const hello = new Uint8Array(RESUME_LENGTH);
  hello[0] = RESUME;
  hello.set(token, TOKEN_AT);
  new DataView(hello.buffer).setBigUint64(TOKEN_END, BigInt(received), true);

  return hello;
};

/** Rex's first message on a data socket, or null if it isn't a whole welcome. */
export const readWelcome = (bytes: Uint8Array) => {
  if (bytes[0] !== WELCOME || bytes.length < WELCOME_LENGTH) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  return {
    nonce: String(view.getBigUint64(NONCE_AT, true)),
    token: bytes.slice(TOKEN_AT, TOKEN_END),
  };
};
