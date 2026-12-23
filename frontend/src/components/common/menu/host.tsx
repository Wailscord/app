import { useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { LayerDocument } from "../layer/Layer";
import { MenuPositionContext, type MenuPosition } from "./ContextMenu";

interface OpenMenu {
  key: number;
  position: MenuPosition;
  owner?: Document;
  render: (close: () => void) => ReactNode;
}

let current: OpenMenu | null = null;
let nextKey = 1;
let hostMounted = 0;
let selfRootCreated = false;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

export function closeContextMenu() {
  current = null;
  emit();
}

export function closeDocumentMenu(owner: Document) {
  if (current?.owner === owner) closeContextMenu();
}

type PointerLike = Pick<MouseEvent, "clientX" | "clientY" | "preventDefault" | "stopPropagation">;

export function openContextMenu(event: ReactMouseEvent | PointerLike, render: (close: () => void) => ReactNode) {
  event.preventDefault();
  event.stopPropagation();
  const owner = "currentTarget" in event ? event.currentTarget?.ownerDocument : undefined;
  current = { key: nextKey++, position: { x: event.clientX, y: event.clientY }, owner, render };
  if (hostMounted === 0 && !selfRootCreated) {
    selfRootCreated = true;
    const el = document.createElement("div");
    document.body.appendChild(el);
    createRoot(el).render(<ContextMenuHost />);
  }
  emit();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  hostMounted++;
  return () => {
    listeners.delete(fn);
    hostMounted--;
  };
}

function subscribeVisibility(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useContextMenuOpen(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => current !== null, () => false);
}

export function ContextMenuHost() {
  const menu = useSyncExternalStore(subscribe, () => current);
  if (menu == null) return null;
  return (
    <LayerDocument value={menu.owner}>
      <MenuPositionContext.Provider key={menu.key} value={menu.position}>
        {menu.render(closeContextMenu)}
      </MenuPositionContext.Provider>
    </LayerDocument>
  );
}
