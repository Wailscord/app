import { useState } from "react";
import { useDeadline } from "@/components/common/useDeadline";
import { readJSON, writeJSON } from "./core";

export function useNoticeDismissal(key: string) {
  const [state, setState] = useState(() => ({ key, until: readJSON<number>(key, 0) }));
  const until = state.key === key ? state.until : readJSON<number>(key, 0);
  const dismissed = until > Date.now();
  useDeadline(dismissed ? until : Infinity);
  return {
    dismissed,
    dismiss(next: number) {
      writeJSON(key, next);
      setState({ key, until: next });
    },
  };
}
