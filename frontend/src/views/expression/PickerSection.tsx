import { useState, type ReactNode } from "react";
import { cx } from "@/components/common";
import { ChevronSmallDownIcon } from "@/icons";
import { readJSON, writeJSON } from "@/stores/core";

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
  const title = <>{icon}<span className="body-sm/semibold">{name}</span></>;
  return <section className="pickerSection" data-picker-section={id} aria-label={name}>
    {onToggle ? <button type="button" className="pickerSectionHeader" aria-expanded={open} onClick={onToggle}>
      {title}
      <ChevronSmallDownIcon size="xs" color="currentColor" className={cx("pickerSectionChevron", !open && "isCollapsed")} />
      {!open && <span className="pickerSectionPreview" aria-hidden>{preview}</span>}
    </button> : <div className="pickerSectionHeader">{title}</div>}
    {open && children}
  </section>;
}
