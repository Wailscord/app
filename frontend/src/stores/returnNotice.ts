import { create } from "zustand";
import type { MessageKey } from "@/i18n";
import { getCurrentUserId, useUserStore } from "./user";

interface ReturnNotice { account: string; label: MessageKey; back(): void }
const useNotice = create<{ notice?: ReturnNotice }>(() => ({}));

export function showReturnNotice(label: MessageKey, back: () => void) {
  const account = getCurrentUserId();
  if (account) useNotice.setState({ notice: { account, label, back } });
}

export const dismissReturnNotice = () => useNotice.setState({ notice: undefined });

export function useReturnNotice() {
  const account = useUserStore((s) => s.currentUserId);
  return useNotice(({ notice }) => notice?.account === account ? notice : undefined);
}
