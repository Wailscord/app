import { useState, type ReactNode } from "react";
import { readJSON, writeJSON } from "@/stores/core";
import { ListHeader } from "./PickerParts";

export function useCollapsedSections(key: string) {
  const [collapsed, setCollapsed] = useState(() => readJSON<string[]>(key, []));
  function setOpen(id: string, open: boolean) {
    const rest = collapsed.filter((entry) => entry !== id);
    const next = open ? rest : [...rest, id];
    setCollapsed(next);
    writeJSON(key, next);
  }
  return { collapsed, setOpen };
}

interface Props {
  id: string;
  icon: ReactNode;
  name: string;
  open?: boolean;
  onToggle?: () => void;
  preview?: ReactNode;
  children: ReactNode;
}

export function PickerSection({ id, icon, name, open = true, onToggle, preview, children }: Props) {
  return <section className="pickerSection" data-picker-section={id} aria-label={name}>
    <ListHeader name={name} icon={icon} open={onToggle && open} onToggle={onToggle} preview={preview} />
    {open && children}
  </section>;
}
