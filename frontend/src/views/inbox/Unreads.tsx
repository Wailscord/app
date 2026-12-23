import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, ContextMenu, Popout, Scroller, Spinner, Text, Tooltip } from "@/components/common";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { BellIcon, CheckmarkLargeIcon, ChevronSmallRightIcon, DoubleCheckmarkIcon } from "@/icons";
import { isMac, useHeaderShortcut } from "@/keybinds";
import {
  getActiveThreads, getCurrentUserId, isBlockedOrIgnored, isForumLike, isGuildOrCategoryOrChannelMuted, isThread,
  setting, useChannelMessages, useChannelStore, useGuildStore, useMemberStore, useReadStateStore, useRelationshipStore,
  useUserGuildSettingsStore, useUserSettingsStore, useUserStore,
} from "@/stores";
import { bulkAck } from "@/stores/actions/channels";
import { loadEvents } from "@/stores/actions/events";
import { markEvents, useEventReadVersion, visibleEvents, type UnreadEvents } from "@/stores/eventReadState";
import type { ScheduledEvent } from "@/stores/events";
import { api } from "@/stores/actions/messages";
import { updateUserSettings } from "@/stores/actions/misc";
import { canReadHistory, useCanReadHistory } from "@/stores/channelAccess";
import { formatDate, isSameDay } from "@/utils/dates";
import { compareIds } from "@/utils/snowflake";
import { MessagePreview } from "@/views/chat/MessagePreview";
import { startsNewGroup } from "@/views/chat/grouping";
import { trackShiftKey, useShiftHeld } from "@/views/chat/message/keyboard";
import type { EventPage } from "@/views/events/EventActions";
import { EventCard, GuildEvents } from "@/views/events/GuildEvents";
import { ForumPosts } from "@/views/forum";
import { openModal } from "@/views/menus/shared";
import { MessageType } from "@/views/chat/constants";
import { guildMuteEntry, notificationBellEntries, report } from "@/views/menus/notifications";
import { InboxAction, InboxCard, InboxEmpty, InboxTutorial, type InboxJump } from "./InboxCard";
import { canMarkRead, markInboxRead, restoreUnread, unreadSnapshot, visibleUnread, type InboxEntry, type UnreadEntry } from "./unreadChannels";
import { cachedPreview, collapsePatch, inboxSettingId, inRange, previewLimit, previewMessages } from "./unreadModel";
import { watchPageEdits } from "@/stores/pageEdits";
import "./unreads.css";

function Notifications({ channel }: { channel: Channel }) {
  return <Tooltip text={t("h850Ss")}><span className="inboxUnreadBell">
    <Popout align="right" animation="none" renderPopout={({ closePopout }) => {
      const items = notificationBellEntries(channel);
      if (channel.guild_id && !isThread(channel)) items.push({ type: "group", items: [guildMuteEntry(channel.guild_id)] });
      return <ContextMenu inline items={items} onClose={closePopout} aria-label={t("ljs3Oe")} />;
    }}>
      <Button variant="secondary" size="small" icon={BellIcon} aria-label={t("h850Ss")} />
    </Popout>
  </span></Tooltip>;
}

function usePreview(entry: UnreadEntry, enabled: boolean) {
  const cache = useChannelMessages(entry.id);
  const cached = useMemo(() => enabled ? cachedPreview(entry, cache) : undefined, [enabled, entry, cache]);
  const [page, setPage] = useState<Message[] | "error">();
  const watching = Array.isArray(page) || (enabled && cached == null && page == null);
  useEffect(() => {
    if (!watching || !canReadHistory(visibleUnread(entry))) return;
    let active = true;
    const edits = watchPageEdits((id) => id === entry.id);
    void api<Message[]>("GET", `/channels/${entry.id}/messages`, undefined, { limit: ["30"], around: [entry.after] }).then(
      (messages) => {
        if (!active || !canReadHistory(visibleUnread(entry))) return;
        edits.follow(previewMessages(entry, edits.apply(messages)), setPage);
      },
      () => { if (active) setPage("error"); },
    );
    return () => { active = false; edits.stop(); };
  }, [entry, watching]);
  return { rows: cached ?? page, retry: () => setPage(undefined) };
}

function PreviewRows({ rows, channel, entry, jump }: { rows: Message[]; channel: Channel; entry: UnreadEntry; jump: InboxJump }) {
  const last = rows.at(-1);
  const dates = rows.length > 0 && !isSameDay(Date.parse(rows[0].timestamp), Date.now());
  return <>
    {rows.map((message, index) => <Fragment key={message.id}>
      {dates && (!index || !isSameDay(Date.parse(message.timestamp), Date.parse(rows[index - 1].timestamp))) &&
        <div className="inboxUnreadDivider">{formatDate(message.timestamp, "LL")}</div>}
      <div className="inboxPreviewRow" tabIndex={0} onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          event.currentTarget.closest(".inboxChannel")?.querySelector<HTMLElement>(".inboxDestination")?.focus();
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          jump(channel, message.id, event.shiftKey);
        }
      }}>
        <MessagePreview message={message} channel={channel} rich groupStart={!index || startsNewGroup(channel, rows[index - 1], message)} />
        {message.type !== MessageType.THREAD_CREATED && <Button className="inboxJump" size="small" variant="secondary"
          onClick={(event) => jump(channel, message.id, event.shiftKey)}>{t("k5WiPf")}</Button>}
      </div>
    </Fragment>)}
    {compareIds(last?.id, entry.through) < 0 && <Button size="small" variant="link" icon={ChevronSmallRightIcon} iconPosition="end"
      onClick={(event) => jump(channel, last?.id ?? entry.first ?? entry.after, event.shiftKey)}>{t("9OB9hq")}</Button>}
  </>;
}

function ForumRows({ entry, channel, jump }: { entry: UnreadEntry; channel: Channel; jump: InboxJump }) {
  if (!entry.guildId) return null;
  const posts = getActiveThreads(entry.guildId, entry.id).filter((post) => inRange(entry, post.id) &&
    !isGuildOrCategoryOrChannelMuted(entry.guildId, post.id) && canReadHistory(post) &&
    !(post.owner_id && isBlockedOrIgnored(post.owner_id))).sort((a, b) => compareIds(a.id, b.id));
  return <>
    <ForumPosts channel={channel} posts={posts.slice(0, previewLimit)} onOpen={(post, shift) => jump(post, undefined, shift)} />
    {(!posts.length || posts.length > previewLimit) && <Button size="small" variant="link"
      onClick={(event) => jump(channel, undefined, event.shiftKey)}>{t("9OB9hq")}</Button>}
  </>;
}

interface CardControls {
  collapsed: boolean;
  toggle(): void;
  action: ReactNode;
  more?: (node: HTMLDivElement | null) => void | (() => void);
}

function EventRows({ entry, events, close, collapsed, toggle, action, more }: CardControls & {
  entry: UnreadEvents; events: ScheduledEvent[]; close(): void;
}) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    if (collapsed || status !== "loading" || !visibleEvents(entry).length) return;
    let active = true;
    loadEvents(entry.guildId).then(
      () => { if (active) setStatus("ready"); },
      () => { if (active) setStatus("failed"); },
    );
    return () => { active = false; };
  }, [entry, collapsed, status]);
  function open({ eventId, occurrenceId, page, keepOpen }: {
    eventId?: string; occurrenceId?: string; page?: EventPage; keepOpen?: boolean;
  }) {
    const account = getCurrentUserId();
    const current = visibleEvents(entry);
    if (!account || !current.length || (eventId && !current.some((event) => event.id === eventId))) return;
    openModal((dismiss) => <GuildEvents guildId={entry.guildId} eventId={eventId} account={account} onClose={dismiss} occurrenceId={occurrenceId} page={page} />);
    if (!keepOpen) close();
  }
  return <>
    <InboxCard eventGuildId={entry.guildId} onJump={(event) => open({ keepOpen: event.shiftKey })} collapsed={collapsed}
      onToggle={toggle} mentionCount={entry.mentions} actions={action}>
      {status === "ready" ? <div className="events-stack">{events.map((event) => <EventCard key={event.id} event={event} close={close}
        open={(occurrenceId, page) => open({ eventId: event.id, occurrenceId, page })} />)}</div>
        : <PreviewStatus failed={status === "failed"} retry={() => setStatus("loading")} />}
    </InboxCard>
    {more && (collapsed || status !== "loading") && <div ref={more} />}
  </>;
}

function PreviewStatus({ failed, retry }: { failed: boolean; retry(): void }) {
  return <div className="inboxUnreadStatus">{failed ? <>
    <Text role="alert" color="text-feedback-critical">{t("AsdJpO")}</Text>
    <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button>
  </> : <Spinner />}</div>;
}

function UnreadCard({ entry, channel, jump, collapsed, toggle, action, more }: CardControls & {
  entry: UnreadEntry; channel: Channel; jump: InboxJump;
}) {
  const forum = isForumLike(channel);
  const readable = useCanReadHistory(channel);
  const { rows, retry } = usePreview(entry, readable && !collapsed && !forum);
  const first = forum || !readable ? undefined : (Array.isArray(rows) ? rows[0]?.id : undefined) ?? entry.first ?? entry.after;
  return <>
    <InboxCard channel={channel} onJump={(event) => jump(channel, first, event.shiftKey)} collapsed={collapsed || !readable} onToggle={readable ? toggle : undefined}
      mentionCount={entry.mentions} actions={<><Notifications channel={channel} />{action}</>}>
      {forum ? <ForumRows channel={channel} entry={entry} jump={jump} /> :
        Array.isArray(rows) ? <PreviewRows rows={rows} channel={channel} entry={entry} jump={jump} /> :
        <PreviewStatus failed={rows === "error"} retry={retry} />}
    </InboxCard>
    {more && (!readable || collapsed || forum || rows != null) && <div ref={more} />}
  </>;
}

function useUndo() {
  const stack = useRef<{ entry: InboxEntry; request: Promise<void> }[]>([]);
  useEffect(() => {
    let pending = false;
    function undo(event: KeyboardEvent) {
      if (pending || event.defaultPrevented || event.key !== "z" || !(isMac ? event.metaKey : event.ctrlKey) || event.altKey || event.shiftKey ||
        document.querySelector('[aria-modal="true"]') || document.activeElement?.closest('input,textarea,[contenteditable="true"],[role="textbox"]')) return;
      const item = stack.current.pop();
      if (!item) return;
      event.preventDefault();
      pending = true;
      report(item.request.then(() => restoreUnread(item.entry), () => undefined).finally(() => { pending = false; }));
    }
    document.addEventListener("keydown", undo);
    return () => document.removeEventListener("keydown", undo);
  }, []);
  return (entry: InboxEntry) => {
    if (!canMarkRead(entry)) return;
    const item = { entry, request: entry.kind === "events" ? markEvents(entry) : bulkAck([entry.id]) };
    stack.current.push(item);
    report(item.request.catch((error) => {
      stack.current = stack.current.filter((undo) => undo !== item);
      throw error;
    }));
  };
}

type VisibleEntry = { collapsed: boolean } & (
  { entry: UnreadEntry; channel: Channel } | { entry: UnreadEvents; events: ScheduledEvent[] }
);

function useVisibleEntries(entries: InboxEntry[]) {
  const [changes, setChanges] = useState(() => new Map<string, { collapsed: boolean }>());
  useEventReadVersion();
  useChannelStore((s) => s.v);
  useGuildStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  useReadStateStore((s) => s.v);
  useUserGuildSettingsStore((s) => s.v);
  useUserSettingsStore((s) => s.v);

  const visible: VisibleEntry[] = [];
  for (const entry of entries) {
    const collapsed = changes.get(entry.id)?.collapsed ??
      setting("guilds", "guilds", entry.guildId ?? "0", "channels", inboxSettingId(entry), "collapsedInInbox") === true;
    if (entry.kind === "events") {
      const events = visibleEvents(entry);
      if (events.length) visible.push({ entry, events, collapsed });
    } else {
      const channel = visibleUnread(entry);
      if (channel) visible.push({ entry, channel, collapsed });
    }
  }
  function toggle(entry: InboxEntry, collapsed: boolean) {
    const change = { collapsed };
    setChanges((prev) => new Map(prev).set(entry.id, change));
    report(updateUserSettings(() => collapsePatch(setting("guilds", "guilds"), entry, collapsed)).finally(() => {
      setChanges((prev) => {
        if (prev.get(entry.id) !== change) return prev;
        const next = new Map(prev);
        next.delete(entry.id);
        return next;
      });
    }));
  }
  return { visible, toggle };
}

export function Unreads({ jump, markAllRef, close }: {
  jump: InboxJump; markAllRef: RefObject<(() => Promise<void>) | null>; close(): void;
}) {
  const [entries] = useState(unreadSnapshot);
  const [limit, setLimit] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const mark = useUndo();
  const shift = useShiftHeld();
  const { visible, toggle } = useVisibleEntries(entries);
  useLayoutEffect(() => {
    markAllRef.current = () => markInboxRead(entries);
    return () => { markAllRef.current = null; };
  }, [entries, markAllRef]);
  useHeaderShortcut((action) => {
    if (action !== "readTop") return;
    const top = visible.find(({ collapsed, entry }) => !collapsed && canMarkRead(entry));
    if (top) mark(top.entry);
  });

  const more = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        setLimit((n) => n + 1);
      }
    }, { root: scroller.current, rootMargin: "0px 0px 2000px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  if (!visible.length) return <InboxEmpty />;
  return <Scroller type="thin" className="inboxScroller" ref={scroller} onMouseMove={trackShiftKey}>
    <InboxTutorial />
    {visible.slice(0, limit).map((row, index) => {
      const { entry, collapsed } = row;
      const server = shift && entry.guildId != null;
      const controls = {
        collapsed, toggle: () => toggle(entry, !collapsed),
        more: index + 1 === limit && limit < visible.length ? more : undefined,
        action: <InboxAction label={server ? "5lLMhM" : "e6RscS"} icon={server ? DoubleCheckmarkIcon : CheckmarkLargeIcon}
          disabled={!canMarkRead(entry)} onClick={(event) => {
            if (event.shiftKey && entry.guildId) report(markInboxRead(entries, entry.guildId));
            else mark(entry);
          }} />,
      };
      return <Fragment key={entry.id}>
        {visible[index - 1]?.entry.priority !== entry.priority && (entry.priority === 7 || entry.priority === 8) &&
          <div className="inboxUnreadDivider">{t(entry.priority === 7 ? "2Ys7nu" : "roBMzj")}</div>}
        {"events" in row ? <EventRows {...controls} entry={row.entry} events={row.events} close={close} />
          : <UnreadCard {...controls} entry={row.entry} channel={row.channel} jump={jump} />}
      </Fragment>;
    })}
  </Scroller>;
}
