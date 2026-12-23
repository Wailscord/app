import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Clickable, Popout } from "@/components/common";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import { t } from "@/i18n";
import { matchingActivity, useMemberActivity } from "@/stores/memberActivity";
import { usePresenceStore } from "@/stores/presence";
import { useUser } from "@/stores/user";
import { GameActivityWidget, useActivityCatalog, type ActivityCatalog, type GameStat } from "@/views/profile/GameActivityWidget";
import { CloudPlayTip } from "@/views/activities/CloudPlay";
import { ActivityHeader } from "./ActivityHeader";
import { ActivityRowArt } from "./ActivityArt";
import { ActivityDetails } from "./ActivityDetails";
import "./memberActivity.css";

type Page = NonNullable<ReturnType<typeof useMemberActivity>["page"]>;
type Item = {
  page: Page;
  entry: MemberActivityEntry;
  first: boolean;
  shown: boolean;
  select(entry?: MemberActivityEntry): void;
};

function GameItem({ catalog, ...item }: Item & { catalog: ActivityCatalog }) {
  const { entry, page } = item;
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const current = useCallback(() => page.current(entry), [page, entry]);
  useEffect(() => {
    if (!row.current || visible) return;
    const observer = new IntersectionObserver(([hit]) => { if (hit.isIntersecting) setVisible(true); });
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [visible]);
  return <GameActivityWidget applicationId={visible && entry.content_type === 1 ? entry.extra.application_id : undefined}
    userId={entry.author_id} current={current} catalog={catalog}>
    {stat => <ActivityItem {...item} stat={stat} row={row} />}
  </GameActivityWidget>;
}

function ActivityItem({ page, entry, first, shown, select, stat, row }: Item & { stat?: GameStat; row?: Ref<HTMLDivElement> }) {
  const author = useUser(entry.author_id);
  const activity = usePresenceStore(() => matchingActivity(entry));
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);
  const card = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(hover.current); };
  }, []);
  useLayoutEffect(() => {
    if (shown && keyboard.current) {
      queueMicrotask(() => details.current?.focus({ preventScroll: true }));
      keyboard.current = false;
    }
    return () => clearTimeout(hover.current);
  }, [shown]);
  if (!author) return null;
  const current = () => mounted.current && page.current(entry);
  const open = () => { clearTimeout(hover.current); if (current()) select(entry); };
  const close = () => { clearTimeout(hover.current); if (shown) select(); };
  function leave() {
    clearTimeout(hover.current);
    hover.current = setTimeout(() => {
      if (!details.current?.contains(document.activeElement) && !document.querySelector(".modalOuterContainer, .menuLayer")) close();
    }, 100);
  }
  const props = { entry, activity, author, channel: page.channel, close, current, stat };
  return <div ref={row} role="listitem" className="maRow" onMouseLeave={leave} onMouseEnter={() => {
    clearTimeout(hover.current);
    if (!shown) hover.current = setTimeout(() => {
      if (!document.querySelector(".maPopout:focus-within, .modalOuterContainer, .menuLayer")) open();
    }, 100);
  }}>
    <Popout position="left" shouldShow={shown} onRequestOpen={open} onRequestClose={close} ignoreModalClicks
      renderPopout={() => <div ref={details} onMouseEnter={() => clearTimeout(hover.current)} onMouseLeave={leave}
        role="dialog" aria-label={t("6gwSFY")} className="maPopout" tabIndex={-1}>
        <ActivityDetails {...props} />
      </div>}>
      <Clickable ref={card} data-member-activity-item className="maItem" aria-haspopup="dialog" onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        if (shown) details.current?.focus({ preventScroll: true });
        else { keyboard.current = true; open(); }
      }}>
        <ActivityRowArt {...props} firstApplication={first} selected={shown} hovered={shown} />
      </Clickable>
    </Popout>
    {first && !shown && entry.content_type === 1 && <CloudPlayTip source={entry.extra.application_id} target={card} />}
  </div>;
}

interface View {
  guildId: string;
  channelId: string;
  top: number;
  height: number;
  onHeight(value: number): void;
}

function useSeen(page: Page | undefined, hidden: boolean, count: number, bottom: number) {
  const [focused, setFocused] = useState(() => document.hasFocus());
  const visible = useRef({ page, count: 0 });
  const snapshot = page?.snapshot;
  const active = focused && !hidden;
  useEffect(() => {
    const update = () => setFocused(document.hasFocus());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => { window.removeEventListener("focus", update); window.removeEventListener("blur", update); };
  }, []);
  useLayoutEffect(() => {
    visible.current = { page, count: 0 };
    if (!active || !snapshot) return;
    const start = Date.now();
    return () => {
      const { page: last, count: seen } = visible.current;
      if (last && seen && Date.now() - start >= 3000) last.inbox.markSeen(last.rows, seen);
    };
  }, [snapshot, active]);
  useLayoutEffect(() => {
    visible.current.page = page;
    visible.current.count = Math.max(visible.current.count, Math.min(count, Math.floor(bottom / 72)));
  }, [page, count, bottom, active]);
}

export function MemberActivity({ guildId, channelId, top, height, onHeight }: View) {
  const { page, hidden } = useMemberActivity(guildId, channelId);
  const [expanded, expand] = useState(false);
  const [selected, select] = useState<MemberActivityEntry>();
  const element = useRef<HTMLDivElement>(null);
  const total = page?.rows.length ?? 0;
  const count = hidden ? 0 : expanded ? total : Math.min(total, 3);
  const catalog = useActivityCatalog(!!page && count > 0 && page.rows.some((entry, i) => i < count && entry.content_type === 1));
  useSeen(page, hidden, count, top + height);
  useLayoutEffect(() => {
    if (!selected) return;
    const index = page?.rows.indexOf(selected) ?? -1;
    if (index < 0 || index >= count) select(undefined);
  }, [page, count, selected]);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) { onHeight(0); return; }
    const measure = () => onHeight(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [count, total, onHeight]);
  if (!page || !total) return null;
  const seen = new Set<string>();
  const items = [];
  for (let i = 0; i < count; i++) {
    const entry = page.rows[i];
    const application = "application_id" in entry.extra && entry.extra.application_id;
    const first = !!application && !seen.has(application);
    if (application) seen.add(application);
    const key = `${entry.id}:${entry.original_id ?? ""}:${entry.author_id}`;
    const item = { entry, first, page, shown: selected === entry, select };
    items.push(entry.content_type === 1 ? <GameItem key={key} {...item} catalog={catalog} /> : <ActivityItem key={key} {...item} />);
  }
  return <div ref={element} className="maFeed">
    <ActivityHeader count={total} hidden={hidden} expanded={expanded} expand={() => expand(!expanded)} toggle={page.inbox.toggle} />
    {items}
  </div>;
}
