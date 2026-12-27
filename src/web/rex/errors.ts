/**
 * Two codes are the page's own. `disconnected` means that the connection was
 * down or dropped, so Rex may or may not have received the request. `unreadable`
 * means that Rex answered, but the page can't read the answer.
 */
export class RexError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "RexError";
    this.code = code;
  }
}
