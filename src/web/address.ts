const STORAGE_KEY = "rex-pane.address";

export const takeAddress = () => {
  const given = location.hash.slice(1);

  if (given === "") {
    return new URLSearchParams(sessionStorage.getItem(STORAGE_KEY) ?? "");
  }

  sessionStorage.setItem(STORAGE_KEY, given);
  history.replaceState(null, "", location.pathname);

  return new URLSearchParams(given);
};

export const reloadOnNewAddress = () => {
  addEventListener("hashchange", () => {
    location.reload();
  });
};
