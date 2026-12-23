import type { MenuEntry } from "@/components/common";
import type { ContextMenuTarget, ContextMenuTargets, SlotName, SlotProps } from "./api";
import { ExtensionBoundary } from "./Boundary";
import { menuItems, slotEntries, useContributions, type ModalEntry } from "./registry";

export function Slot<S extends SlotName>({ name, props }: { name: S; props: SlotProps[S] }) {
  const slots = useContributions((s) => s.slots);
  const entries = slotEntries(slots, name);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map((e) => {
        const C = e.component;
        return (
          <ExtensionBoundary key={e.key} ext={e.ext}>
            <C {...props} />
          </ExtensionBoundary>
        );
      })}
    </>
  );
}

export function useExtensionMenuItems<T extends ContextMenuTarget>(
  target: T,
  ctx: ContextMenuTargets[T] | undefined,
): MenuEntry[] {
  const menus = useContributions((s) => ctx && s.menus);
  return menus && ctx ? menuItems(menus, target, ctx) : [];
}

function ModalContent({ render, close }: { render: ModalEntry["render"]; close: () => void }) {
  return render(close);
}

export function ExtensionOverlays() {
  const modals = useContributions((s) => s.modals);
  return (
    <>
      <Slot name="app.overlays" props={{}} />
      {modals.map(({ key, ext, render, close }) => (
        <ExtensionBoundary key={key} ext={ext} onError={close}>
          <ModalContent render={render} close={close} />
        </ExtensionBoundary>
      ))}
    </>
  );
}
