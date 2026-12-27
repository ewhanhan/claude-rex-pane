export const find = <Kind extends Element>(
  selector: string,
  kind: new () => Kind,
  root: ParentNode = document
) => {
  const element = root.querySelector(selector);

  if (element instanceof kind) {
    return element;
  }

  throw new Error(`Missing ${selector}`);
};

export const nextEvent = async (target: EventTarget, type: string) => {
  const { promise, resolve } = Promise.withResolvers<Event>();
  target.addEventListener(type, resolve, { once: true });

  return await promise;
};
