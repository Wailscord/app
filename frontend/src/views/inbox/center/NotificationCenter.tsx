import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, Scroller, Spinner, Text, Tooltip, cx } from "@/components/common";
import { t } from "@/i18n";
import { AtIcon, BookmarkIcon, BookmarkOutlineIcon, ChevronSmallDownIcon, DoubleCheckmarkIcon, InboxIcon, SettingsIcon } from "@/icons";
import { getChannel, getCurrentUserId, useMessageStore } from "@/stores";
import { fetchBookmarks, fetchSavedMessages } from "@/stores/actions/savedMessages";
import { savedSession, useSavedMessages, type SavedMessage } from "@/stores/savedMessages";
import { compareIds } from "@/utils/snowflake";
import { openSettings } from "@/views/settings";
import { notificationChannel } from "./notificationAccess";
import { loadNotificationFeed, type NotificationFeed, type NotificationItem } from "./notificationFeed";
import { categories, groupNotifications, type Category } from "./notificationGroups";
import { NotificationRow } from "./NotificationRow";
import "./notificationCenter.css";

type Filter = "all" | "mentions" | "bookmarks";
interface Props {
  feed: NotificationFeed;
  sidebar: boolean;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  selectedId?: string;
  onOpen: (item: NotificationItem) => void;
  onMarkRead: (item: NotificationItem) => void;
  onMarkAllRead: () => void;
}

const headings = { all: "HcoRu0", mentions: "jbV6MM", bookmarks: "2pAkDA" } as const;
const labels = { unread: "sRUdB8", today: "F4jZQs", yesterday: "gnv4pE", older: "exrPZv" } as const;
const rowHeight = 64;

function Header({ filter, onFilter, onMarkAllRead, feed }: Props) {
  const mentions = filter === "mentions";
  const bookmarks = filter === "bookmarks";
  return <header className="notificationCenterHeader">
    <Text tag="h1" variant="body-md/semibold" lineClamp={1} color="text-strong">{t(headings[filter])}</Text>
    <div className="notificationCenterActions">
      <Tooltip position="bottom" text={t(mentions ? "HcoRu0" : "jbV6MM")}>
        <Button size="small" variant="icon-only" icon={AtIcon} aria-pressed={mentions} onClick={() => onFilter(mentions ? "all" : "mentions")} />
      </Tooltip>
      <Tooltip position="bottom" text={t(bookmarks ? "HcoRu0" : "2pAkDA")}>
        <Button size="small" variant="icon-only" icon={bookmarks ? BookmarkIcon : BookmarkOutlineIcon} aria-pressed={bookmarks} onClick={() => onFilter(bookmarks ? "all" : "bookmarks")} />
      </Tooltip>
      <Tooltip position="bottom" text={t("8k+6QY")}>
        <Button size="small" variant="icon-only" icon={DoubleCheckmarkIcon} disabled={!feed.unreadChannelIds.length} onClick={onMarkAllRead} />
      </Tooltip>
      <Tooltip position="bottom" text={t("h850Ss")}>
        <button type="button" className="notificationCenterSettings" onClick={() => openSettings("notifications")}><SettingsIcon size="xs" /></button>
      </Tooltip>
    </div>
  </header>;
}

interface BookmarkSource {
  records: ReadonlyMap<string, SavedMessage>;
  bookmarkIds: ReadonlySet<string>;
}
type Expanded = Record<Category, boolean>;
const sectionChoices = new WeakMap<BookmarkSource, Expanded>();

function bookmarkMessage(session: BookmarkSource, id: string) {
  const row = session.records.get(id);
  if (!row?.message || !session.bookmarkIds.has(id)) return;
  const { message, save_data: data } = row;
  if (data.due_at != null || data.message_id !== id || message.id !== id || data.channel_id !== message.channel_id ||
    (data.author_id && data.author_id !== message.author.id)) return;
  const channel = notificationChannel(message);
  if (!channel || (channel.guild_id ?? null) !== ((data.guild_id ?? message.guild_id) || null)) return;
  return message;
}

function bookmarkItems(session: BookmarkSource) {
  const items: (NotificationItem & { savedAt: number })[] = [];
  for (const [id, row] of session.records) {
    const message = bookmarkMessage(session, id);
    if (message) items.push({ message, kind: "bookmark", unread: false, savedAt: Date.parse(row.save_data.saved_at) });
  }
  return items.sort((a, b) => b.savedAt - a.savedAt || compareIds(b.message.id, a.message.id));
}

function useDay() {
  const [day, setDay] = useState(Date.now);
  useEffect(() => {
    const tomorrow = new Date(day).setHours(24, 0, 0, 0);
    const timer = window.setTimeout(() => setDay(Date.now()), tomorrow - Date.now());
    return () => clearTimeout(timer);
  }, [day]);
  return day;
}

function navigateList(event: KeyboardEvent<HTMLDivElement>) {
  const { key, currentTarget: list, target } = event;
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
    !(target instanceof HTMLElement) || !list.contains(target)) return;
  if (!["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp"].includes(key)) return;
  const entries = list.querySelectorAll<HTMLElement>(".notificationSection, .notificationRowOpen, .notificationCenterFooter button");
  if (!entries.length) return;
  event.preventDefault();
  event.stopPropagation();
  const active = target.closest(".notificationRow")?.querySelector(".notificationRowOpen") ?? target;
  const current = Array.prototype.indexOf.call(entries, active);
  const last = entries.length - 1;
  const page = Math.max(1, Math.floor(list.clientHeight / rowHeight));
  const delta = key === "PageDown" ? page : key === "PageUp" ? -page : key === "ArrowDown" ? 1 : -1;
  const index = key === "Home" ? 0 : key === "End" ? last : current < 0 ? (delta > 0 ? 0 : last) : Math.max(0, Math.min(last, current + delta));
  entries[index].focus({ preventScroll: true });
  entries[index].scrollIntoView({ block: "nearest" });
}

function Loading() {
  return <div className="notificationSkeleton" role="status" aria-label={t("pfChQr")}>
    <span />
    {Array.from({ length: 15 }, (_, i) => <div key={i}><span /><div><span /><span /><span /></div></div>)}
  </div>;
}

function Empty() {
  return <div className="notificationCenterEmpty">
    <InboxIcon size="custom" width={40} height={40} color="var(--background-mod-strong)" />
    <Text variant="body-sm/medium" color="text-muted">{t("O+racd")}</Text>
    <Button variant="secondary" onClick={() => openSettings("notifications")}>{t("klSpfs")}</Button>
  </div>;
}

function useAutofill(filter: Filter, enabled: boolean, visible: number, loadMore: () => void) {
  const scroller = useRef<HTMLDivElement>(null);
  const fills = useRef(0);
  useEffect(() => { fills.current = 0; }, [filter]);
  useEffect(() => {
    const list = scroller.current;
    if (!list || !enabled || fills.current >= 2) return;
    const observer = new ResizeObserver(() => {
      if (fills.current >= 2 || visible >= Math.ceil(list.clientHeight / rowHeight)) return;
      observer.disconnect();
      fills.current++;
      loadMore();
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [filter, enabled, visible, loadMore]);
  return scroller;
}

function Panel(props: Props) {
  const { filter, feed, selectedId, onOpen, onMarkRead, sidebar } = props;
  const bookmarks = filter === "bookmarks";
  const session = useSavedMessages((s) => s.session);
  const savedVersion = useSavedMessages((s) => bookmarks ? s.v : 0);
  const { index, hasMore, bookmarks: page } = session;
  useEffect(() => {
    if (!bookmarks || session !== savedSession() || !getCurrentUserId()) return;
    if (index === "idle") void fetchSavedMessages();
    else if (index === "loaded" && hasMore && page === "idle") void fetchBookmarks();
  }, [bookmarks, session, index, hasMore, page]);
  const saved = useMemo(() => bookmarks ? bookmarkItems(session) : [], [bookmarks, session, savedVersion, feed]);
  const day = useDay();
  const groups = useMemo(() => groupNotifications(bookmarks ? [] : feed.items, filter === "mentions", selectedId,
    (id) => getChannel(id)?.guild_id, day), [bookmarks, filter, feed.items, selectedId, day]);
  const sections = categories.filter((category) => groups[category].length);
  const [expanded, setExpanded] = useState(() => sectionChoices.get(session));
  const hasUnreads = groups.unread.length !== 0;
  useLayoutEffect(() => {
    if (!expanded && (feed.loaded || feed.failed) && !bookmarks) setExpanded({ unread: true, today: !hasUnreads, yesterday: false, older: false });
  }, [expanded, feed.loaded, feed.failed, bookmarks, hasUnreads]);
  function toggle(category: Category) {
    if (!expanded) return;
    const next = { ...expanded, [category]: !expanded[category] };
    sectionChoices.set(session, next);
    setExpanded(next);
  }
  function openBookmark(item: NotificationItem) {
    if (session === savedSession() && bookmarkMessage(session, item.message.id) === item.message) onOpen(item);
  }

  const failed = bookmarks ? index === "failed" || page === "failed" : feed.failed;
  const loading = !failed && (bookmarks ? index !== "loaded" || (hasMore && page !== "loaded") : !feed.loaded || feed.loading);
  const more = bookmarks ? hasMore : filter === "all" && feed.hasMore;
  const canLoad = !loading && !failed && more;
  const empty = !sections.length && !saved.length;
  const loadMore = useCallback(() => {
    if (session !== savedSession() || !getCurrentUserId()) return;
    if (!bookmarks) loadNotificationFeed();
    else if (session.index === "failed") void fetchSavedMessages();
    else void fetchBookmarks();
  }, [bookmarks, session]);
  const last = sections.at(-1);
  const visible = saved.length + sections.reduce((total, category) => total + (expanded?.[category] ? groups[category].length : 0), 0);
  const scroller = useAutofill(filter, canLoad && (!last || !!expanded?.[last] || feed.unloadedUnread), visible, loadMore);

  return <nav className="notificationCenter" data-sidebar={sidebar} aria-label={t(headings[filter])}
    onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
    <Header {...props} />
    {filter === "all" && feed.loaded && !failed && !hasUnreads && !feed.unloadedUnread &&
      <div className="notificationCaughtUp" role="status">
        <Text variant="body-sm/medium" color="none">{t("6XMM+D")}</Text><DoubleCheckmarkIcon size="sm" />
      </div>}
    <Scroller key={filter} ref={scroller} fade className={cx("notificationCenterList", bookmarks && "ungrouped")}
      aria-busy={loading} tabIndex={0} onKeyDown={navigateList} onScroll={({ currentTarget: list }) => {
        if (canLoad && list.scrollHeight - list.scrollTop - list.clientHeight <= list.clientHeight / 2) loadMore();
      }}>
      {sections.map((category) => <Fragment key={category}>
        <button type="button" className="notificationSection" aria-expanded={!!expanded?.[category]} onClick={() => toggle(category)}>
          <Text tag="span" variant="body-sm/medium" color="none">{t(labels[category])}</Text><ChevronSmallDownIcon size="xxs" />
        </button>
        {expanded?.[category] && groups[category].map((group) => <NotificationRow key={group.item.message.id} {...group} onOpen={onOpen} onMarkRead={onMarkRead} />)}
      </Fragment>)}
      {saved.map((item) => <NotificationRow key={item.message.id} item={item} count={1} selected={selectedId === item.message.id} onOpen={openBookmark} onMarkRead={onMarkRead} />)}
      {failed ? <div className="notificationCenterFooter">
        <Text role="alert" color="text-feedback-critical" variant="body-sm/medium">{t("R0RpRX")}</Text>
        <Button variant="secondary" onClick={loadMore}>{t("w3ND8L")}</Button>
      </div> : loading ? empty ? <Loading /> : <div className="notificationCenterFooter"><Spinner aria-label={t("pfChQr")} /></div>
        : more ? <div className="notificationCenterFooter"><Button variant="secondary" onClick={loadMore}>{t("XBlaiC")}</Button></div>
          : empty && <Empty />}
    </Scroller>
  </nav>;
}

export function NotificationCenter(props: Props) {
  const generation = useMessageStore((s) => s.generation);
  return <Panel key={generation} {...props} />;
}
