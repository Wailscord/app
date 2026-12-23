import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Scroller, SearchBar } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon } from "@/icons";
import type { ChannelTab, WidgetRoom } from "./widgetChannelAccess";
import type { RoomSection } from "./widgetChannelSections";

interface Item { group: RoomSection; room?: WidgetRoom; top: number; height: number }

function layout(groups: RoomSection[], expanded: ReadonlySet<string>) {
  const items: Item[] = [];
  let height = 0;
  for (const group of groups) {
    items.push({ group, top: height, height: 40 });
    height += 40;
    for (const room of group.rooms) {
      const n = expanded.has(room.channel.id) ? Math.min(25, room.occupants.length) : 0;
      const size = n ? 50 + 34 * n + 6 : 50;
      items.push({ group, room, top: height, height: size });
      height += size;
    }
  }
  return { items, height };
}

function useViewport(items: Item[], search: string, recent: string | undefined) {
  const list = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const focus = useRef<{ index: number; last: boolean } | null>(null);
  function measure() {
    const node = list.current;
    if (node) setView({ top: node.scrollTop, height: node.clientHeight });
  }
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!list.current) return;
    list.current.scrollTop = 0;
    measure();
  }, [search]);
  const lastStar = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!recent) { lastStar.current = undefined; return; }
    if (lastStar.current === recent || !list.current) return;
    const row = items.find(item => item.room?.channel.id === recent && (search || item.group.key === "FAVORITES"));
    if (!row && items[0]?.group.key !== "FAVORITES") return;
    lastStar.current = recent;
    list.current.scrollTop = row ? Math.max(0, row.top - 8) : 0;
    measure();
  }, [items, recent, search]);
  useLayoutEffect(() => {
    const target = focus.current;
    if (!target) return;
    focus.current = null;
    const buttons = list.current?.querySelectorAll<HTMLElement>(`[data-room-index="${target.index}"] [data-room-target]`);
    buttons?.[target.last ? buttons.length - 1 : 0]?.focus();
  }, [view]);
  function jump(index: number, last: boolean) {
    const item = items[index];
    const node = list.current;
    if (!node || !item) return;
    const bottom = item.top + (last ? item.height : Math.min(item.height, 50));
    if (item.top < node.scrollTop) node.scrollTop = item.top;
    else if (bottom > node.scrollTop + node.clientHeight) node.scrollTop = bottom - node.clientHeight;
    focus.current = { index, last };
    measure();
  }
  return { list, measure, view, jump };
}

interface Props {
  tab: ChannelTab;
  groups: RoomSection[];
  expanded: ReadonlySet<string>;
  sections: { collapsed(key: string): boolean; toggle(key: string): void };
  recent?: string;
  query: string;
  change(value: string): void;
  search: string;
  reduced: boolean;
  children(room: WidgetRoom, key: string): ReactNode;
}

function Header({ group, sections }: { group: RoomSection; sections: Props["sections"] }) {
  const collapsed = sections.collapsed(group.key);
  const Chevron = collapsed ? ChevronSmallRightIcon : ChevronSmallDownIcon;
  return <h3 className="wc-room-header body-sm/medium">{group.key === "SEARCH_RESULTS" ? group.title :
    <button type="button" data-room-target aria-expanded={!collapsed} onClick={() => sections.toggle(group.key)}>
      {group.title}{collapsed && ` (${group.count})`}<Chevron size="xxs" /></button>}</h3>;
}

export function WidgetRoomList({ tab, groups, expanded, sections, recent, query, change, search, reduced, children }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const { items, height } = useMemo(() => layout(groups, expanded), [groups, expanded]);
  const { list, measure, view, jump } = useViewport(items, search, recent);
  const voice = tab === "voice";
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.contains(event.target as Node)) return;
    const key = event.key, input = event.target === field.current;
    if (key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      change("");
      field.current?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End", "PageUp", "PageDown"].includes(key) || input && (key === "Home" || key === "End")) return;
    const start = search ? 1 : 0;
    const end = items.length - 1;
    if (end < start) return;
    event.preventDefault();
    event.stopPropagation();
    const parent = (event.target as HTMLElement).closest<HTMLElement>("[data-room-index]");
    const index = Number(parent?.dataset.roomIndex ?? -1);
    const step = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (parent && step) {
      const buttons = parent.querySelectorAll<HTMLElement>("[data-room-target]");
      const local = Math.max(0, Array.prototype.indexOf.call(buttons, event.target));
      const target = buttons[local + step];
      if (target) { target.focus(); return; }
    }
    const page = Math.max(1, Math.floor(view.height / 50));
    const next = key === "Home" ? start : key === "End" ? end : step > 0 ? (index < start || index === end ? start : index + 1)
      : step < 0 ? (index <= start ? end : index - 1) : Math.max(start, Math.min(end, index + (key === "PageUp" ? -page : page)));
    jump(next, step < 0 || key === "End");
  }
  const top = Math.min(view.top, Math.max(height - view.height, 0));
  const visible = [];
  for (let index = 0; index < items.length; index++) {
    const { top: offset, height: size, group, room } = items[index];
    if (offset > top + view.height + 200) break;
    if (offset + size < top - 200) continue;
    visible.push(<div key={`${group.key}:${room?.channel.id ?? "header"}`} style={{ top: offset, height: size }}
      className="wc-room-item" role="listitem" aria-posinset={index + 1} aria-setsize={items.length}
      data-room-index={index} data-room-section={group.key}>
      {room ? children(room, group.key) : <Header group={group} sections={sections} />}
    </div>);
  }
  return <div className="wc-widget-rooms" data-room-tab={tab} data-reduced={reduced || undefined} onKeyDown={move}>
    <SearchBar query={query} inputRef={field} onChange={change} className="wc-room-search" onClear={() => change("")} size="md"
      placeholder={t(voice ? "OV3KfO" : "xB/0Z9")} />
    <Scroller className="wc-room-list" ref={list} role="list" aria-label={t(voice ? "OGiMXJ" : "OIgYlQ")} onScroll={measure}>
      <div className="wc-room-items" style={{ height }}>{visible}</div>
    </Scroller>
  </div>;
}
