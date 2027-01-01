import { useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { cx, Tooltip } from "@/components/common";
import type { IconProps } from "@/icons";
import { RailPill } from "./PickerParts";
import { usePickerRedesign } from "./pickerRedesign";

export interface RailSizes {
  tile: number;
  icon: number;
}

const LEGACY: RailSizes = { tile: 32, icon: 24 };
const REDESIGN: RailSizes = { tile: 40, icon: 20 };

export interface RailEntry {
  id: string;
  label: string;
  tooltip?: ReactNode;
  kind: "icon" | "guild" | "pack" | "emojiPack";
  tight?: boolean;
  lineBefore?: boolean;
  lineAfter?: boolean;
  disabled?: boolean;
  render(selected: boolean, sizes: RailSizes): ReactNode;
}

interface RailShortcut {
  first: number;
  shown: boolean;
  icon: ComponentType<IconProps>;
  label: string;
}

interface Props {
  entries: RailEntry[];
  active: number;
  header?: ReactNode;
  shortcut?: RailShortcut;
  onJump(index: number): void;
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(".pickerRailItem"));
  const index = items.findIndex((item) => item === document.activeElement);
  event.preventDefault();
  event.stopPropagation();
  items.at(event.key === "ArrowDown" ? Math.min(index + 1, items.length - 1) : Math.max(index - 1, 0))?.focus();
}

function RailItem({ entry, selected, focusable, onJump }: { entry: RailEntry; selected: boolean; focusable: boolean; onJump(): void }) {
  const redesign = usePickerRedesign().enabled;
  const tooltip = entry.tooltip ?? (redesign && entry.label);
  const button = <button type="button" className="pickerRailItem" data-kind={entry.kind} data-selected={selected} data-tight={entry.tight}
    tabIndex={focusable ? 0 : -1} aria-label={entry.label} aria-disabled={entry.disabled} onClick={entry.disabled ? undefined : onJump}>
    <RailPill selected={selected} />
    {entry.render(selected, redesign ? REDESIGN : LEGACY)}
  </button>;
  return tooltip ? <Tooltip text={tooltip} position="right" labelChild={false}>{button}</Tooltip> : button;
}

export function PickerRail({ entries, active, header, shortcut, onJump }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const available = shortcut?.shown ?? false;
  const first = shortcut?.first ?? -1;
  const [visible, setVisible] = useState(available);
  useLayoutEffect(() => setVisible(available), [available]);
  const target = () => list.current?.querySelector<HTMLElement>(`[data-category="${first}"]`);
  function onScroll() {
    const node = target(), box = list.current;
    if (node && box) setVisible(available && node.offsetTop > box.scrollTop + box.clientHeight - 1);
  }
  const ShortcutIcon = shortcut?.icon;
  return <div className="pickerRail">
    <div ref={list} className="pickerRailList scroller-base scroller-none" onScroll={onScroll} onKeyDown={moveFocus}>
      {header}
      {entries.map((entry, index) => <div key={entry.id} data-category={index}>
        {entry.lineBefore && <hr className="pickerRailLine" />}
        <RailItem entry={entry} selected={index === active} focusable={index === Math.max(active, 0)} onJump={() => onJump(index)} />
        {entry.lineAfter && <hr className="pickerRailLine" />}
      </div>)}
    </div>
    {available && ShortcutIcon && <button type="button" className={cx("pickerRailShortcut", !visible && "hidden")} aria-hidden={!visible} tabIndex={visible ? 0 : -1}
      aria-label={shortcut.label} onClick={() => {
        onJump(first);
        target()?.scrollIntoView({ block: "start" });
      }}><ShortcutIcon size="custom" width={24} height={24} color="currentColor" /></button>}
  </div>;
}
