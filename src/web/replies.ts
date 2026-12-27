import type { Terminal } from "@xterm/xterm";

declare module "@xterm/xterm" {
  interface Terminal {
    readonly _core: {
      readonly coreService: {
        readonly onUserInput: (listener: () => void) => void;
      };
    };
  }
}

/**
 * Listens to what the person sends with the keyboard, the mouse, or a paste.
 * xterm.js also answers questions from programs, and reports both in `onData`.
 * Rex answers these questions too, so the answers of xterm.js are left out.
 * Only an internal event of xterm.js tells the two apart. It fires right before
 * `onData`.
 */
export const onTyped = (
  xterm: Pick<Terminal, "_core" | "onData">,
  listener: (data: string) => void
) => {
  let isTyped = false;

  xterm._core.coreService.onUserInput(() => {
    isTyped = true;
  });

  xterm.onData((data) => {
    if (isTyped) {
      isTyped = false;
      listener(data);
    }
  });
};
