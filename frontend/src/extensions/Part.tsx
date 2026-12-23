import type { ReactNode } from "react";
import type { ClientPart } from "./api";
import { useHook } from "./hooks";

export const usePart = (part: ClientPart) => useHook("ui.visible", true, { part });

export function Part({ name, children }: { name: ClientPart; children: ReactNode }) {
  return usePart(name) ? children : null;
}
