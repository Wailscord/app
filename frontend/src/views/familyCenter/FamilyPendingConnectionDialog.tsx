import { useContributions } from "@/extensions/registry";
import { getPendingFamilyConnection, onPendingFamilyConnectionChange } from "@/stores/familyPendingConnection";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { FamilyConnectionDialog } from "./FamilyConnectionDialog";

let closeActive: (() => void) | undefined;

export function resumeFamilyConnection(): boolean {
  const invitation = getPendingFamilyConnection();
  if (!invitation) return false;
  closeActive?.();
  const account = useUserStore.getState(), gateway = useLurkingStore.getState();
  const subscriptions: (() => void)[] = [];
  let closeEntry: (() => void) | undefined;
  const current = () => closeActive === close;
  const close = () => {
    if (!current()) return;
    closeActive = undefined;
    for (const unsubscribe of subscriptions) unsubscribe();
    closeEntry?.();
  };
  closeActive = close;
  closeEntry = openModal(() => <FamilyConnectionDialog invitation={invitation} onClose={close} isCurrent={current} />);
  subscriptions.push(
    useContributions.subscribe((state) => {
      if (!state.modals.some((modal) => modal.close === closeEntry)) close();
    }),
    onPendingFamilyConnectionChange(() => {
      const pending = getPendingFamilyConnection();
      if (pending && pending !== invitation) close();
    }),
    useUserStore.subscribe((state) => {
      if (state.currentUserId !== account.currentUserId || state.authSession !== account.authSession) close();
    }),
    useLurkingStore.subscribe((state) => {
      if (state.generation !== gateway.generation || state.sessionId !== gateway.sessionId || state.connected !== gateway.connected) close();
    }),
  );
  return true;
}
