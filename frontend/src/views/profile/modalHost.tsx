import { useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { on } from "@/stores/dispatcher";

type Render = (close: () => void) => ReactNode;

let modals: { key: number; render: Render }[] = [];
let nextKey = 1;
let mounted = false;
const listeners = new Set<() => void>();

function setModals(next: typeof modals) {
  modals = next;
  for (const fn of listeners) fn();
}

on(["READY", "LOGOUT"], () => {
  if (modals.length) setModals([]);
});

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function Host() {
  const list = useSyncExternalStore(subscribe, () => modals);
  return list.map((m) => <ModalSlot key={m.key} id={m.key} render={m.render} />);
}

function ModalSlot({ id, render }: { id: number; render: Render }) {
  return render(() => setModals(modals.filter((m) => m.key !== id)));
}

export function openPeopleModal(render: Render): () => void {
  if (!mounted) {
    mounted = true;
    const el = document.createElement("div");
    document.body.appendChild(el);
    createRoot(el).render(<Host />);
  }
  const key = nextKey++;
  setModals([...modals, { key, render }]);
  return () => setModals(modals.filter((m) => m.key !== key));
}
