import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";
import "./tabbar.css";

export interface TabBarItem {
  id: string;
  label: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  action?: boolean;
  header?: boolean;
  separator?: boolean;
  "aria-label"?: string;
}

export interface TabBarProps {
  items: TabBarItem[];
  selected: string;
  onSelect: (id: string) => void;
  type?: "top" | "top-pill" | "side";
  look?: "brand" | "themed";
  className?: string;
  "aria-label"?: string;
}

const TYPE_CLASS = { top: "top", "top-pill": "topPill", side: "side" } as const;

export function TabBar({ items, selected, onSelect, type = "top", look = "brand", className, ...aria }: TabBarProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const tabs = items.filter((i) => !i.header && !i.separator && !i.disabled && !i.action);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = type === "side" ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    const dir = e.key === keys[0] ? -1 : e.key === keys[1] ? 1 : 0;
    if (dir === 0 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const current = tabs.findIndex((t) => t.id === selected);
    let next = current + dir;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = tabs.length - 1;
    const target = tabs.at((next + tabs.length) % tabs.length);
    if (target == null) return;
    listRef.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(target.id)}"]`)?.focus();
    onSelect(target.id);
  };
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-orientation={type === "side" ? "vertical" : "horizontal"}
      className={cx("tabBar", TYPE_CLASS[type], className)}
      onKeyDown={onKeyDown}
      {...aria}
    >
      {items.map((item) => {
        if (item.separator) return <div key={item.id} role="separator" className="tabBarSeparator" />;
        if (item.header) {
          return (
            <div key={item.id} className="tabBarHeader">
              <div className="tabBarHeaderText">{item.label}</div>
            </div>
          );
        }
        const isSelected = item.id === selected;
        return (
          <div
            key={item.id}
            role={item.action ? "button" : "tab"}
            tabIndex={isSelected || item.action && !item.disabled ? 0 : -1}
            data-tab-id={item.id}
            aria-selected={item.action ? undefined : isSelected}
            onKeyDown={item.action && !item.disabled ? (event) => {
              if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
                event.preventDefault();
                onSelect(item.id);
              }
            } : undefined}
            aria-disabled={item.disabled || undefined}
            aria-label={item["aria-label"]}
            className={cx("tabBarItem", look, isSelected && "selected", item.disabled && "disabled", item.destructive && "destructive", "wc-focus-ring")}
            onClick={item.disabled ? undefined : () => onSelect(item.id)}
          >
            <span className="tabBarItemText">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}
