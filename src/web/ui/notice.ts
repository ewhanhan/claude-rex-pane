import { find } from "./dom.ts";

/**
 * Creates the two banners: one for the connection, and one for messages. An
 * empty message hides the first one. A link waits in the second one for the
 * person, because a page can't open a link unasked.
 */
export const createNotices = () => {
  const connection = find("#connection", HTMLParagraphElement);
  const notice = find("#notice", HTMLDivElement);
  const text = find("#notice-text", HTMLParagraphElement);

  const hide = () => {
    notice.hidden = true;
  };

  const show = (...content: readonly (Node | string)[]) => {
    text.replaceChildren(...content);
    notice.hidden = false;
  };

  find("#notice-close", HTMLButtonElement).addEventListener("click", hide);

  return {
    offerLink: (url: string) => {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = url;
      anchor.addEventListener("click", hide);
      show("Open ", anchor);
    },
    show: (message: string) => {
      show(message);
    },
    showConnection: (message: string) => {
      connection.hidden = message === "";
      connection.textContent = message;
    },
  };
};
