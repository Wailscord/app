import { Children, Fragment, isValidElement, type ComponentType, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import type { IconProps } from "@/icons";
import type { NavItem } from "./navigation";

export type MenuColor = "default" | "danger" | "brand" | "premium" | "success";

interface BaseEntry {
  id: string;
  label?: ReactNode;
  subtext?: ReactNode;
  disabled?: boolean;
  color?: MenuColor;
}

interface RowEntry extends BaseEntry {
  iconLeft?: ComponentType<IconProps> | ReactElement;
  subtextLineClamp?: number;
}

export interface ItemEntry extends RowEntry {
  type: "item";
  icon?: ComponentType<IconProps> | ReactElement;
  shortcut?: string;
  loading?: boolean;
  badge?: ReactNode;
  action?: (event?: MouseEvent | KeyboardEvent) => void;
  keepOpen?: boolean;
  keepOpenOnShift?: boolean;
  children?: MenuEntry[];
}

export interface CheckboxEntry extends RowEntry {
  type: "checkbox";
  checked: boolean;
  action: () => void;
}

export interface RadioEntry extends RowEntry {
  type: "radio";
  checked: boolean;
  action: () => void;
}

export interface ControlEntry extends BaseEntry {
  type: "control";
  control: (state: { focused: boolean }) => ReactNode;
}

export interface SeparatorEntry {
  type: "separator";
  id?: string;
}

export interface GroupEntry {
  type: "group";
  id?: string;
  label?: ReactNode;
  items: MenuEntry[];
}

export type MenuEntry = ItemEntry | CheckboxEntry | RadioEntry | ControlEntry | SeparatorEntry | GroupEntry;

type Without<T> = Omit<T, "type">;
export type MenuItemProps = Omit<ItemEntry, "type" | "children"> & { children?: ReactNode; items?: MenuEntry[] };
export type MenuCheckboxItemProps = Without<CheckboxEntry>;
export type MenuRadioItemProps = Without<RadioEntry>;
export type MenuControlItemProps = Without<ControlEntry>;
export interface MenuGroupProps {
  label?: ReactNode;
  children?: ReactNode;
}

export function MenuItem(_: MenuItemProps): null {
  return null;
}
export function MenuCheckboxItem(_: MenuCheckboxItemProps): null {
  return null;
}
export function MenuRadioItem(_: MenuRadioItemProps): null {
  return null;
}
export function MenuControlItem(_: MenuControlItemProps): null {
  return null;
}
export function MenuSeparator(): null {
  return null;
}
export function MenuGroup(_: MenuGroupProps): null {
  return null;
}

function toEntry(el: ReactElement): MenuEntry | MenuEntry[] | null {
  const props = el.props as Record<string, unknown> & { children?: ReactNode };
  switch (el.type) {
    case MenuItem: {
      const { children, items, ...rest } = props as MenuItemProps;
      const sub = childrenToEntries(children);
      return { type: "item", ...rest, children: sub.length > 0 ? sub : items };
    }
    case MenuCheckboxItem:
      return { type: "checkbox", ...(props as MenuCheckboxItemProps) };
    case MenuRadioItem:
      return { type: "radio", ...(props as MenuRadioItemProps) };
    case MenuControlItem:
      return { type: "control", ...(props as MenuControlItemProps) };
    case MenuSeparator:
      return { type: "separator" };
    case MenuGroup:
      return { type: "group", label: (props as MenuGroupProps).label, items: childrenToEntries(props.children) };
    case Fragment:
      return childrenToEntries(props.children);
    default:
      return null;
  }
}

export function childrenToEntries(children: ReactNode): MenuEntry[] {
  const out: MenuEntry[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const entry = toEntry(child);
    if (Array.isArray(entry)) out.push(...entry);
    else if (entry != null) out.push(entry);
  });
  return out;
}

export function navigable(entries: MenuEntry[]): NavItem[] {
  const out: NavItem[] = [];
  for (const e of entries) {
    if (e.type === "separator") continue;
    if (e.type === "group") {
      out.push(...navigable(e.items));
      continue;
    }
    if (e.disabled) continue;
    const children = e.type === "item" && e.children != null && e.children.length > 0 ? navigable(e.children) : undefined;
    out.push({ key: e.id, children });
  }
  return out;
}
