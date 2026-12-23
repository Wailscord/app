let live: { assertive: HTMLElement; polite: HTMLElement } | undefined;

function log(politeness: "assertive" | "polite") {
  const node = document.createElement("div");
  node.setAttribute("role", "log");
  node.setAttribute("aria-live", politeness);
  node.setAttribute("aria-relevant", "additions");
  return node;
}

export function announce(message: string, politeness: "assertive" | "polite" = "assertive") {
  if (typeof document === "undefined") return;
  const first = !live?.assertive.isConnected;
  if (!live || first) {
    const root = document.createElement("div");
    root.className = "hiddenVisually";
    live = { assertive: log("assertive"), polite: log("polite") };
    root.append(live.assertive, live.polite);
    document.body.prepend(root);
  }
  const region = live[politeness];
  const add = () => {
    const entry = document.createElement("div");
    entry.textContent = message;
    region.append(entry);
    setTimeout(() => entry.remove(), 7000);
  };
  if (first) setTimeout(add, 100);
  else add();
}
