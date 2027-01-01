import { useState, type ReactNode } from "react";
import { readJSON, writeJSON } from "@/stores/core";
import { ListHeader } from "./PickerParts";
import type { FoldPhase } from "./sectionMotion";

export function useCollapsedSections(key: string) {
  const [collapsed, setCollapsed] = useState(() => readJSON<string[]>(key, []));
  function setOpen(id: string, open: boolean) {
    const rest = collapsed.filter((entry) => entry !== id);
    const next = open ? rest : [...rest, id];
    setCollapsed(next);
    writeJSON(key, next);
  }
  return { collapsed, setOpen, isOpen: (id: string) => !collapsed.includes(id) };
}

interface Props {
  id: string;
  icon: ReactNode;
  name: string;
  open?: boolean;
  onToggle?: () => void;
  phase?: FoldPhase;
  preview?: ReactNode;
  children: ReactNode;
}

export function PickerSection({ id, icon, name, open = true, onToggle, phase, preview, children }: Props) {
  return <section className="pickerSection" data-picker-section={id} data-fold={id} data-phase={phase} aria-label={name}>
    <ListHeader name={name} icon={icon} open={onToggle && open} onToggle={onToggle} phase={phase} preview={preview} />
    {(open || phase === "closing") && children}
  </section>;
}
