import { useEffect } from "react";
import { create } from "zustand";
import { isPhone } from "@/platform/phone";

type Kind = "menu" | "more" | "reactions";

export const useMessagePopout = create<{ id?: string; kind?: Kind }>(() => ({}));

export function setMessagePopout(id: string, kind: Kind, open: boolean) {
  const state = useMessagePopout.getState();
  if (open) useMessagePopout.setState({ id, kind });
  else if (state.id === id && state.kind === kind) useMessagePopout.setState({ id: undefined, kind: undefined });
}

export function useOpenMessagePopout(id: string, kind: Kind) {
  useEffect(() => {
    setMessagePopout(id, kind, true);
    return () => setMessagePopout(id, kind, false);
  }, [id, kind]);
}

export function sheetIcon<T>(icon: T) {
  return isPhone() ? icon : undefined;
}
