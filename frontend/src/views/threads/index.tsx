import { useFlagAge } from "@/views/forum/flagAge";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Popout, Scroller, SearchBar, Spinner, Text } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { ModerationIcon, MoreHorizontalIcon, ThreadIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { isPhone, usePhone } from "@/platform/phone";
import { getChannel, hasJoinedThread, isArchivedThread, isThread, useActiveThreads, useCan, useChannel, useCurrentUser, useMember, useMessage } from "@/stores";
import { loadArchivedThreads, resolveThread, searchThreads } from "@/stores/actions/channels";
import type { ThreadBrowserLocation } from "@/stores/actions/creation";
import { Permissions } from "@/utils";
import { WebPresenceNotice } from "@/views/webPresence/WebPresenceNotice";
import { ThreadNotice } from "./ThreadNotice";
import { ThreadRow } from "./ThreadRow";
import { channelPath, getRoute, navigate } from "@/router";
import { latestActivity, openListedThread, threadCreationRights, visibleThread } from "./browser";
import { MessageList } from "@/views/chat";
import { useAccess, useCanReadHistory, useChannelBarrier } from "@/stores/channelAccess";
import { openCreateThread } from "@/views/composer/Creation";
import { ChannelGate } from "@/views/chat/ChannelGate";
import { Composer } from "@/views/composer";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { NotificationsButton } from "@/views/channelHeader/NotificationsButton";
import { ChannelContextMenu } from "@/views/menus";
import { useUIState } from "@/views/uiState";
import { isModeratorReportChannel } from "@/stores/channel";
import { openSideThread } from "@/stores/readState";
import { openModView } from "@/views/guilds/modView/state";
import "./threads.css";

const emptyArt = "https://cdn.discordapp.com/assets/content/a55e53565529b99537f24e9111b39ad84565ad76ac91760cfb5450a069dd640c.svg";

interface ThreadPage {
  ids: Set<string>;
  offset: number;
  status: "idle" | "loading" | "more" | "done" | "error";
  name?: string;
}

function firstPage(status: ThreadPage["status"], name?: string): ThreadPage {
  return { ids: new Set(), offset: 0, status, name };
}

function useThreadPages(channelId: string, initial: ThreadPage["status"]) {
  const [page, setPage] = useState(() => firstPage(initial));
  const load = () => setPage((prev) => prev.status === "loading" ? prev : { ...prev, status: "loading" });
  useEffect(() => {
    if (page.status !== "loading") return;
    let current = true;
    const fetchPage = async () => {
      const { offset, name } = page;
      try {
        const response = await (name == null ? loadArchivedThreads(channelId, { offset }) : searchThreads(channelId, name, { offset }));
        if (!current) return;
        const ids = new Set(page.ids);
        for (const thread of response.threads) ids.add(thread.id);
        const more = response.has_more && response.next_offset > offset;
        setPage({ ids, name, offset: response.next_offset, status: more ? "more" : "done" });
      } catch {
        if (current) setPage({ ...page, status: "error" });
      }
    };
    void fetchPage();
    return () => { current = false; };
  }, [channelId, page]);
  const reset = (name?: string) => setPage(firstPage(name ? "loading" : "idle", name));
  return { ...page, load, reset };
}

function useThreadGroups(channelId: string, guildId: string, { ids, name }: ThreadPage) {
  const active = useActiveThreads(guildId, channelId);
  const channel = useChannel(channelId);
  useCan(Permissions.MANAGE_THREADS, channel);
  useMember(guildId, useCurrentUser()?.id);

  const previous = useRef<string[]>([]);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const changed = previous.current.filter((id) => getChannel(id)?.thread_metadata?.archived);
    if (changed.length) setClosed((ids) => new Set([...ids, ...changed]));
    previous.current = active.map((thread) => thread.id);
  }, [active]);

  const results: Channel[] = [];
  for (const id of ids) {
    const thread = getChannel(id);
    if (!visibleThread(thread, guildId, channelId)) continue;
    if (name || isArchivedThread(thread)) results.push(thread);
  }
  if (name) return [{ label: "", threads: results }];

  const joined: Channel[] = [];
  const other: Channel[] = [];
  for (const thread of active) {
    if (!visibleThread(thread, guildId, channelId)) continue;
    (hasJoinedThread(thread) ? joined : other).push(thread);
  }
  for (const id of closed) {
    if (ids.has(id)) continue;
    const thread = getChannel(id);
    if (visibleThread(thread, guildId, channelId) && isArchivedThread(thread)) results.push(thread);
  }
  return [
    { label: t("4E27fz", { count: joined.length }), threads: joined.sort(latestActivity) },
    { label: t("csPc4D", { count: other.length }), threads: other.sort(latestActivity) },
    { label: t("wUNQ+w"), threads: results.sort(latestActivity) },
  ];
}

interface BrowserProps {
  parent: Channel;
  guildId: string;
  readable: boolean;
  onClose(): void;
}

function ThreadBrowser({ parent, guildId, readable, onClose }: BrowserProps) {
  const channelId = parent.id;
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!readable || isPhone()) return;
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [readable]);
  const archive = useThreadPages(channelId, readable ? "loading" : "done");
  const search = useThreadPages(channelId, "idle");
  const page = search.name ? search : archive;
  const loading = page.status === "loading";
  const canCreate = useAccess(() => !!threadCreationRights(parent));
  const create = (location: ThreadBrowserLocation) => {
    onClose();
    openCreateThread(parent, { location });
  };
  const open = (id: string, shift: boolean) => {
    if (!visibleThread(getChannel(id), guildId, channelId)) return;
    onClose();
    openListedThread(guildId, channelId, id, shift);
  };
  const groups = useThreadGroups(channelId, guildId, page);
  const empty = groups.every((group) => !group.threads.length);
  return <div className="threadsBrowser">
    <header className="header">
      <ThreadIcon />
      <Text variant="heading-sm/semibold" color="text-strong">{t("E3H5lE")}</Text>
      {readable && <>
        <div className="divider" />
        <form role="search" onSubmit={(event) => {
          event.preventDefault();
          const name = query.trim();
          if (name && (name !== search.name || !loading)) search.reset(name);
        }}>
          <SearchBar inputRef={input} query={query} onChange={(value) => {
            setQuery(value);
            if (!value) {
              if (search.name) search.reset();
              input.current?.focus();
            }
          }} placeholder={t("h0JN7Q")} />
        </form>
      </>}
      {canCreate && <Button size="small" onClick={() => create("Thread Browser Toolbar")}>{t("CumH4u")}</Button>}
    </header>
    <Scroller key={page.name ?? ""} className="threadsScroller" type="thin" fade
      onScroll={page.status !== "more" ? undefined : ({ currentTarget: list }) => {
        if (list.scrollHeight - list.scrollTop - list.clientHeight < 200) page.load();
      }}>
      {groups.map(({ label, threads }) => threads.length === 0 ? null : <section key={label}>
        {label && <Text className="sectionHeader" variant="body-sm/medium">{label}</Text>}
        {threads.map((thread) => <ThreadRow key={thread.id} thread={thread} open={(shift) => open(thread.id, shift)} />)}
      </section>)}
      {loading && <div className={empty ? "threadsLoading" : "threadsFooter"}><Spinner /></div>}
      {page.status === "error" && <div className="threadsFooter">
        <Text color="text-feedback-critical" role="alert">{t("O1iRT8")}</Text>
        <Button variant="secondary" size="small" onClick={page.load}>{t("w3ND8L")}</Button>
      </div>}
      {page.status === "more" && <div className="threadsFooter">
        <Button variant="secondary" size="small" onClick={page.load}>{t("F4MCUO")}</Button>
      </div>}
      {empty && page.status === "done" && <div className="threadsEmpty" role="status">
        <img className="threadsEmpty-art" src={emptyArt} width={256} height={144} alt="" />
        <Text variant="heading-xl/semibold">{t("HgTQ8p")}</Text>
        <Text color="text-default">{t("jmq9GC")}</Text>
        {canCreate && <Button className="threadsEmpty-create" onClick={() => create("Thread Browser Empty State")}>{t("rBIGBL")}</Button>}
      </div>}
    </Scroller>
  </div>;
}

export function ThreadsPopout({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const parent = useChannel(channel.id);
  const barrier = useChannelBarrier(parent, channel.guild_id ?? null);
  const readable = useCanReadHistory(parent);
  const account = useCurrentUser()?.id;
  if (!account || barrier || !parent?.guild_id || parent.guild_id !== channel.guild_id) return null;
  return <ThreadBrowser key={`${account}:${parent.id}:${readable}`} parent={parent} guildId={parent.guild_id} readable={readable} onClose={onClose} />;
}

export function ThreadsButton({ channel }: { channel: Channel }) {
  const [openedFor, setOpenedFor] = useState<string>();
  const open = openedFor === channel.id;
  const allowed = !useChannelBarrier(channel, channel.guild_id ?? null);
  useEffect(() => { if (!allowed || !open) setOpenedFor(undefined); }, [allowed, open]);
  if (!allowed) return null;
  return <Popout shouldShow={open} onRequestOpen={() => setOpenedFor(channel.id)} onRequestClose={() => setOpenedFor(undefined)}
    align="right" animation="none" renderPopout={({ closePopout }) => <ThreadsPopout channel={channel} onClose={closePopout} />}>
    <HeaderIcon icon={ThreadIcon} label={t("B2panI")} selected={open} />
  </Popout>;
}

function ReportedMember({ post }: { post: Channel }) {
  const userId = useMessage(post.id, post.id)?.message_snapshots?.[0]?.moderator_report?.reported_user_id;
  const guildId = post.guild_id;
  if (!userId || !guildId) return null;
  return <HeaderIcon icon={ModerationIcon} label={t("Beo/7v")} onClick={() => {
    navigate(channelPath(guildId, post.id));
    openModView(guildId, userId);
  }} />;
}

export function ThreadMenuButton({ thread, split }: { thread: Channel; split?: boolean }) {
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  return <Popout shouldShow={open} onRequestClose={() => setOpen(false)} align="right" animation="none" autoInvert={false}
    renderPopout={({ closePopout }) => <ChannelContextMenu inline={!phone} channel={thread} split={split} onClose={closePopout} />}>
    <HeaderIcon icon={MoreHorizontalIcon} label={t("UKOtz+")} selected={open} aria-haspopup="menu" onClick={() => setOpen(!open)} />
  </Popout>;
}

function matchesThread(channel: Channel, guildId: string, parentChannelId?: string) {
  return isThread(channel) && channel.guild_id === guildId && channel.parent_id != null
    && (parentChannelId == null || channel.parent_id === parentChannelId);
}

const unavailableThread = <Text role="alert">This thread is unavailable.</Text>;

export function ThreadLoader({ threadId, guildId, parentChannelId }: { threadId: string; guildId: string; parentChannelId?: string }) {
  const [failed, setFailed] = useState(false);
  const validId = /^[0-9]{1,20}$/.test(threadId);
  useEffect(() => {
    if (!validId) return;
    let active = true;
    resolveThread(threadId, guildId, parentChannelId).then((c) => {
      if (active && !c) setFailed(true);
    }, () => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [threadId, guildId, parentChannelId, validId]);
  return <div className="threadsEmpty">
    {validId && !failed ? <Spinner />
      : parentChannelId == null ? <Text role="alert">This channel is unavailable.</Text>
      : unavailableThread}
  </div>;
}

function AppThread({ guildId, threadId }: { guildId: string; threadId: string }) {
  useLayoutEffect(() => {
    const route = getRoute();
    if (route.name === "channel" && route.threadId === threadId && route.guildId === guildId) {
      navigate(channelPath(guildId, threadId, route.messageId), { replace: true });
    }
  }, [guildId, threadId]);
  return null;
}

function ThreadMessages({ thread }: { thread: Channel }) {
  useLayoutEffect(() => openSideThread(thread.id), [thread.id]);
  return <MessageList channelId={thread.id} guildId={thread.guild_id ?? null} />;
}

export function ThreadPanel({ parentChannelId, threadId }: { parentChannelId: string; threadId: string }) {
  const thread = useChannel(threadId);
  const parent = useChannel(parentChannelId);
  const barrier = useChannelBarrier(thread ?? parent, parent?.guild_id ?? null);
  const readable = useCanReadHistory(parent);
  const close = () => useUIState.getState().setSidePanel(parentChannelId, undefined);
  useFlagAge(thread, close);
  if (barrier || !readable) return <aside className="threadPanel" aria-label={t("E3H5lE")}>
    <ChannelGate barrier={barrier === "spoiler" && (!thread || !parent?.guild_id || !matchesThread(thread, parent.guild_id, parentChannelId)) ? "denied" : barrier ?? "denied"}
      channel={thread ?? parent} guildId={parent?.guild_id ?? null} dismiss={close} />
  </aside>;
  if (!thread || parent?.guild_id == null || !matchesThread(thread, parent.guild_id, parentChannelId)) {
    return <aside className="threadPanel" aria-label={t("E3H5lE")}>
      <header className="threadHeader">
        <Text className="threadTitle">{t("E3H5lE")}</Text>
        <HeaderIcon icon={XSmallIcon} label={t("cpT0Cq")} onClick={close} />
      </header>
      {thread == null && parent?.guild_id != null
        ? <ThreadLoader key={threadId} threadId={threadId} guildId={parent.guild_id} parentChannelId={parentChannelId} />
        : <div className="threadsEmpty">{unavailableThread}</div>}
    </aside>;
  }
  if (parent.type === ChannelType.GUILD_APP) return <AppThread guildId={parent.guild_id} threadId={threadId} />;
  return <aside className="threadPanel" aria-label={t("OkzL+Q", { channelName: thread.name ?? t("E3H5lE") })}>
    <header className="threadHeader" aria-label={t("Pwe8tN")}>
      <ThreadIcon size="refresh_sm" />
      <Text variant="body-md/medium" color="text-strong" className="threadTitle">{thread.name}</Text>
      <NotificationsButton channel={thread} />
      {isModeratorReportChannel(parent) && <ReportedMember post={thread} />}
      <ThreadMenuButton thread={thread} split />
      <HeaderIcon icon={XSmallIcon} label={t("cpT0Cq")} onClick={close} />
    </header>
    <ThreadNotice key={thread.id} thread={thread} />
    <WebPresenceNotice channel={thread} />
    <ThreadMessages thread={thread} />
    <Composer channel={thread} />
  </aside>;
}
