import type { MouseEvent } from "react";
import { ContextMenu, openContextMenu } from "@/components/common";
import type { ContextMenuTarget, ContextMenuTargets } from "./api";
import { menuItems, useContributions } from "./registry";
import { useExtensionMenuItems } from "./Slot";

function ExtensionMenu<T extends ContextMenuTarget>({ target, context, label, close }: {
  target: T; context: ContextMenuTargets[T]; label: string; close(): void;
}) {
  return <ContextMenu items={useExtensionMenuItems(target, context)} aria-label={label} onClose={close} />;
}

export function openExtensionMenu<T extends ContextMenuTarget>(event: MouseEvent, target: T, context: ContextMenuTargets[T], label: string): void {
  if (!menuItems(useContributions.getState().menus, target, context).length) return;
  openContextMenu(event, (close) => <ExtensionMenu target={target} context={context} label={label} close={close} />);
}
