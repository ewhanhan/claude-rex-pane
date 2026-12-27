import type { z } from "zod";

import { controlFrame, resultSchemas, UNREADABLE } from "./api.ts";
import type {
  controlMessage,
  RexMethod,
  RexParams,
  ServerEvent,
} from "./api.ts";

const DELAYS = [250, 500, 1000, 2000, 4000];
const API_REVISION = 40;

const CLIENT = {
  kind: "app",
  name: "claude-rex-pane",
  platform: "web",
  version: "0.1.0",
};

export type ConnectionStatus = "connected" | "connecting" | "reconnecting";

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

export const retryLater = (run: () => void, attempt: number) => {
  const pending = new AbortController();
  const { signal } = pending;

  const fire = () => {
    pending.abort();
    run();
  };

  const timer = setTimeout(fire, DELAYS[Math.min(attempt, DELAYS.length - 1)]);

  signal.addEventListener("abort", () => {
    clearTimeout(timer);
  });
  addEventListener("online", fire, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "visible") {
        fire();
      }
    },
    { signal }
  );

  return () => {
    pending.abort();
  };
};

type Response = Extract<z.infer<typeof controlMessage>, { type: "response" }>;

interface Waiting {
  readonly reject: (error: Error) => void;
  readonly resolve: (response: Response) => void;
}

interface Listeners {
  readonly onEvent: (event: ServerEvent) => void;
  readonly onStatus: (status: ConnectionStatus) => void;
  readonly onWelcome: () => void;
}

interface SocketHandlers {
  readonly onClose: () => void;
  readonly onMessage: (text: string) => void;
  readonly onOpen: () => void;
}

interface ControlSocket {
  readonly isOpen: () => boolean;
  readonly send: (text: string) => void;
}

interface RexOptions {
  readonly connect: (handlers: SocketHandlers) => ControlSocket;
  readonly retry: (run: () => void, attempt: number) => () => void;
}

export const openControlSocket =
  (url: string) => (handlers: SocketHandlers) => {
    const socket = new WebSocket(url, "rex.control.v1");
    socket.addEventListener("open", handlers.onOpen);
    socket.addEventListener("message", (event) => {
      handlers.onMessage(String(event.data));
    });
    socket.addEventListener("close", handlers.onClose);

    return {
      isOpen: () => socket.readyState === WebSocket.OPEN,
      send: (text: string) => {
        socket.send(text);
      },
    };
  };

export const createRex = ({ connect, retry }: RexOptions) => {
  const waiting = new Map<string, Waiting>();
  let socket: ControlSocket | undefined;
  let welcomed = false;
  let reconnectToken: string | undefined;
  let attempt = 0;
  let lastId = 0;

  const receive = (text: string, listeners: Listeners) => {
    const { data: message } = controlFrame.safeParse(text);

    if (message === undefined) {
      console.warn("Rex pane: a message from Rex could not be read.");

      return;
    }

    if (message.type === "event") {
      listeners.onEvent(message.payload);
    } else if (message.type === "welcome") {
      welcomed = true;
      attempt = 0;
      reconnectToken = message.client?.reconnect_token;
      listeners.onStatus("connected");
      listeners.onWelcome();
    } else {
      const request = waiting.get(message.id);
      waiting.delete(message.id);

      request?.resolve(message);
    }
  };

  const isConnected = () => welcomed && socket?.isOpen() === true;

  const open = (listeners: Listeners) => {
    const next = connect({
      onClose: () => {
        welcomed = false;

        for (const request of waiting.values()) {
          request.reject(
            new RexError(
              "disconnected",
              "The connection to Rex dropped before it answered. Check whether the change was made before you try again."
            )
          );
        }

        waiting.clear();
        listeners.onStatus("reconnecting");
        retry(() => {
          open(listeners);
        }, attempt);
        attempt += 1;
      },
      onMessage: (text) => {
        receive(text, listeners);
      },
      onOpen: () => {
        next.send(
          JSON.stringify({
            api_revision: API_REVISION,
            client: CLIENT,
            reconnect_token: reconnectToken,
            type: "hello",
          })
        );
      },
    });

    socket = next;
  };

  const call = async <Method extends RexMethod>(
    method: Method,
    payload: RexParams[Method]
  ) => {
    if (!isConnected()) {
      throw new RexError(
        "disconnected",
        "Rex wasn't connected, so nothing changed. Try again when the connection is back."
      );
    }

    lastId += 1;
    const id = String(lastId);
    const { promise, reject, resolve } = Promise.withResolvers<Response>();
    waiting.set(id, { reject, resolve });
    socket?.send(JSON.stringify({ id, method, payload, type: "request" }));
    const response = await promise;

    if (response.error !== undefined) {
      throw new RexError(response.error.code, response.error.message);
    }

    const result = resultSchemas[method].safeParse(response.payload);

    if (!result.success) {
      console.warn(
        `Rex pane: can't read the answer to ${method}.`,
        result.error
      );

      throw new RexError(UNREADABLE.code, UNREADABLE.message);
    }

    return result.data;
  };

  const start = (listeners: Listeners) => {
    listeners.onStatus("connecting");
    open(listeners);
  };

  return { call, isConnected, start };
};

export type Call = ReturnType<typeof createRex>["call"];
