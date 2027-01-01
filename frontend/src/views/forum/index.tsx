import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDeadline } from "@/components/common/useDeadline";
import { Button, Clickable, ContextMenu, NewBadge, Popout, Scroller, Spinner, Text, Tooltip, openContextMenu, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel, type Message, type Reaction, type User } from "@/discord/types";
import { ArrowsUpDownIcon, ChatIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, EyeSlashIcon, ForumIcon, PinIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { Markdown, parseInlineReply } from "@/markdown";
import { proxied } from "@/platform/native";
import { useSideOpener } from "@/router/panes";
import { useTabScroller } from "@/router/tabScroll";
import { getChannel, isThread, onDispatch, onReactionChange, useReadStateStore, useActiveThreads, useCurrentUser, useGuild, useMember, useUser } from "@/stores";
import { gameForum } from "@/stores/actions/forumCreate";
import { canReadHistory, listedPost, useAccess, useCanReadHistory, useChannelBarrier } from "@/stores/channelAccess";
import { useRelationshipStore } from "@/stores/relationship";
import { isModeratorReportChannel, isPostPinned } from "@/stores/channel";
import { readJSON, writeJSON } from "@/stores/core";
import { forumDefaults, resetForumOptions, setForumOptions, useForumOptions, type ForumOptions } from "@/stores/forum";
import { isNewPost } from "@/stores/forumNew";
import { missingForumUnreads, useForumUnreadCount } from "@/stores/forumUnreads";
import { useThreadMessageCount } from "@/stores/threadCount";
import { ForumPostData, loadArchivedThreads, loadForumPosts, requestForumUnreads, searchThreads, type ArchivedThreadsOptions } from "@/stores/actions/channels";
import { displayName, shortAge, timestampFromId } from "@/utils";
import { formatDate } from "@/utils/dates";
import { compareIds, idFromTimestamp } from "@/utils/snowflake";
import { ChannelHeader } from "@/views/channelHeader";
import { ChannelListNotice } from "@/views/chat/ChannelListNotice";
import { messageRestriction, restrictionText } from "@/views/chat/restrictions";
import { MemberList } from "@/views/members";
import { ChannelContextMenu } from "@/views/menus";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { ThreadPanel } from "@/views/threads";
import { SearchResultsPanel } from "@/views/search";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { usePanelBack } from "@/views/usePanelBack";
import { GamePostCard } from "./GamePostCard";
import { GamePostEmpty, GamePostHeader } from "./GamePosts";
import { filterPosts, gamePostGroups, type ForumFilter, type ForumSort } from "./logic";
import { PostComposer } from "./PostComposer";
import { PostReaction } from "./PostReaction";
import { PostTags } from "./PostTags";
import { TagFilter } from "./TagFilter";
import { ForumChecklist } from "./ForumChecklist";
import { ForumEmpty } from "./ForumEmpty";
import { MediaGuide } from "./MediaGuide";
import { ModQueueNotice } from "./ModQueueNotice";
import { defaultPostReaction, hiddenMediaLabel, postPreview } from "./preview";
import "./forum.css";
import { useShallow } from "zustand/react/shallow";

function PostAuthor({ post, user, name, colon }: { post: Channel; user: User; name: string; colon: boolean }) {
  return <span onClick={(event) => event.stopPropagation()} onContextMenu={(event) => event.stopPropagation()}>
    <Text variant="body-sm/semibold" color="text-muted">
      <Popout position="right" align="top" renderPopout={({ closePopout }) =>
        <UserPopout userId={user.id} guildId={post.guild_id} channelId={post.id} onClose={closePopout} />}>
        <Clickable className="postAuthor" aria-label={t("CSIeU1", { name })} onContextMenu={(event) => openContextMenu(event, (close) =>
          <UserContextMenu user={user} guildId={post.guild_id} channelId={post.id} onClose={close} />)}>{name}</Clickable>
      </Popout>{colon && ":"}
    </Text>
  </span>;
}

function PostCard({ post, parent, preview, onOpen, gallery, fallback }: {
  post: Channel; parent: Channel; preview?: Preview; onOpen?: (post: Channel, shift: boolean) => void; gallery: boolean; fallback?: Reaction;
}) {
  const readable = useCanReadHistory(post);
  const replies = useThreadMessageCount(post.id);
  const unread = useForumUnreadCount(post.id);
  const fresh = useReadStateStore(() => isNewPost(post));
  const byDate = useForumOptions(parent).sortOrder === 1;
  const first = readable && preview && typeof preview === "object" ? preview : undefined;
  const restriction = useRelationshipStore(() => first ? messageRestriction(first) : null);
  const { showAuthor, text, filename, thumbnail, warning, reaction } = useMemo(() => postPreview(first, restriction, gallery, fallback), [first, restriction, gallery, fallback]);
  const owner = useUser(showAuthor ? post.owner_id : undefined) ?? first?.author;
  const member = useMember(post.guild_id, showAuthor ? post.owner_id : undefined);
  const open = ({ shiftKey }: { shiftKey: boolean }) => {
    const current = listedPost(post.id, parent.id);
    if (!current) return;
    if (onOpen) return onOpen(current, shiftKey);
    useUIState.getState().setSidePanel(parent.id, { kind: "thread", panel: { parentChannelId: parent.id, threadId: post.id } });
  };
  const nodes = useMemo(() => {
    if (gallery && thumbnail) return null;
    if (text?.trim()) return parseInlineReply(text);
    return filename ? [{ type: "text" as const, content: filename }] : null;
  }, [text, filename, gallery, thumbnail]);
  const content = !readable ? <Text variant="body-sm/medium" color="text-muted">{t("aBNTxl")}</Text> :
    restriction ? <Text variant="body-sm/medium" color="text-muted" className="restrictedPost">
    {restriction === "suspended" ? restrictionText(restriction, 1) : t(restriction === "blocked" ? "Lkp2fB" : "yWK7ZM")}
  </Text> : preview === null ? <Text variant="body-sm/normal" color="text-muted">{t("mE3KJN")}</Text> :
    nodes && <div className="messageContent"><Markdown nodes={nodes} channelId={post.id} guildId={post.guild_id} /></div>;
  const tagRow = <PostTags post={post} parent={parent} card />;
  const image = thumbnail ? <img src={proxied(thumbnail)} alt="" loading="lazy" /> : warning && <div className="postObscured" role="img" aria-label={hiddenMediaLabel(warning)}><EyeSlashIcon size="sm" /></div>;
  const author = showAuthor && owner && <PostAuthor post={post} user={owner} name={displayName(owner, member)} colon={!gallery} />;
  const title = <Clickable className="headerText" aria-label={t("pgYN6c", { title: post.name ?? "", count: replies })}>
    <Text variant={gallery ? "heading-sm/semibold" : "heading-md/semibold"} className="postTitleText" color="text-strong">{post.name}</Text>
    {fresh && <NewBadge />}
    {isPostPinned(post) && <PinIcon size="xs" />}
  </Clickable>;
  const pill = first && reaction && <PostReaction message={first} reaction={reaction} />;
  const footer = <div className="footer">
    {!gallery && pill}
    <ChatIcon size="xs" /><Text variant="body-sm/medium">{replies}{unread != null && <Text tag="span" variant="body-sm/semibold" color="text-brand"> ({t("z3PEth", { count: unread })})</Text>}</Text>
    {gallery ? pill : <Tooltip text={t("13euCd", { timestamp: formatDate(timestampFromId(post.id), "LLLL") })}><span className="lastActivity">{shortAge(timestampFromId(byDate ? post.id : post.last_message_id ?? post.id))}</span></Tooltip>}
  </div>;
  return <div className="forumPost mainCard" onClick={open} onContextMenu={(event) => openContextMenu(event, (onClose) => <ChannelContextMenu channel={post} onClose={onClose} />)}>
    {gallery ? <>
      <div className="galleryHeader">
        <div className="galleryAuthor">{author}<Text variant="body-xs/normal">{shortAge(timestampFromId(post.id), true)}</Text></div>
        {title}
      </div>
      <div className="galleryBody">
        {image || <div className="galleryText">{content}</div>}
        {tagRow}
      </div>
      {footer}
    </> : <>
      <div className="left">
        <div className="body">
          <div className="header">{title}</div>
          {tagRow}
          <div className="message">{author}{content}</div>
        </div>
        {footer}
      </div>
      {image && <div className="bodyMedia">{image}</div>}
    </>}
  </div>;
}

function SortButton({ channel, view, showResolved, toggleResolved }: {
  channel: Channel; view: ForumOptions; showResolved: boolean; toggleResolved?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const media = channel.type === ChannelType.GUILD_MEDIA;
  const defaults = forumDefaults(channel);
  const Chevron = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  function menu(onClose: () => void) {
    const change = (patch: Partial<ForumOptions>) => {
      setForumOptions(channel.id, patch);
      onClose();
    };
    const items: MenuEntry[] = [{ type: "group", label: t("f8wNDl"), items: [
      { type: "radio", id: "sort-by-recent-activity", label: t("jOPmcI"), checked: view.sortOrder === 0, action: () => change({ sortOrder: 0 }) },
      { type: "radio", id: "sort-by-date-posted", label: t("UIltXd"), checked: view.sortOrder === 1, action: () => change({ sortOrder: 1 }) },
    ] }];
    if (toggleResolved) items.push({ type: "group", label: t("PsM2b4"), items: [
      { type: "checkbox", id: "resolved-flags-none", label: t("XJuakA"), checked: showResolved, action: () => { toggleResolved(); onClose(); } },
    ] });
    if (defaults.canChooseLayout) items.push({ type: "group", label: t("mFMDSq"), items: [
      { type: "radio", id: "view-as-list", label: t("NJFr+g"), checked: view.layout === 1, action: () => change({ layout: 1 }) },
      { type: "radio", id: "view-as-grid", label: t("wKeggb"), checked: view.layout === 2, action: () => change({ layout: 2 }) },
    ] });
    if (channel.available_tags?.length) items.push({ type: "group", label: t("Paxaug"), items: [
      { type: "radio", id: "match-some", label: t("rQ0ctQ"), checked: view.tagSetting === "match_some", action: () => change({ tagSetting: "match_some" }) },
      { type: "radio", id: "match-all", label: t("FCXUu0"), checked: view.tagSetting === "match_all", action: () => change({ tagSetting: "match_all" }) },
    ] });
    items.push({ type: "group", items: [{
      type: "item", id: "reset-all", label: t("3b//lO"),
      action: () => resetForumOptions(channel.id),
    }] });
    return <ContextMenu inline onClose={onClose} aria-label={t(media ? "kQN/bi" : "DJzbkL")} items={items} />;
  }
  return <Popout position="bottom" align="left" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => menu(closePopout)}>
    <button type="button" className="forumToolbarButton forumSort wc-focus-ring" aria-haspopup="menu" aria-label={t(media ? "JxU0wr" : "xyYt8A")}>
      <ArrowsUpDownIcon size="xs" /><Text tag="span" variant="body-sm/medium">{t(defaults.canEditLayout ? "xyYt8A" : "JxU0wr")}</Text><Chevron size="custom" width={20} height={20} />
    </button>
  </Popout>;
}

function ForumSidebar({ channel }: { channel: Channel }) {
  const panel = useChatSidePanel(channel);
  usePanelBack(channel.id, !!panel);
  const openMembers = useCallback(() => useUIState.getState().setSidePanel(channel.id, { kind: "members" }), [channel.id]);
  useSideOpener(panel ? undefined : openMembers);
  if (panel?.kind === "thread") return <ThreadPanel {...panel.panel} />;
  if (panel?.kind === "search") return <SearchResultsPanel channelId={channel.id} search={panel} />;
  if (panel?.kind === "members" && channel.guild_id) return <MemberList guildId={channel.guild_id} channelId={channel.id} />;
  return null;
}

function readablePost(parentId: string, id: string) {
  const post = getChannel(id);
  return post && post.parent_id === parentId && isThread(post) && canReadHistory(post) ? post : undefined;
}

interface ForumPage {
  ids: ReadonlySet<string>;
  offset: number;
  status: "loading" | "failed" | "more" | "done";
}

function useForumPage(channelId: string, name: string, { tags, tagSetting, sort, hideArchived }: ForumFilter) {
  const [page, setPage] = useState<ForumPage>(() => ({ ids: new Set(), offset: 0, status: hideArchived ? "done" : "loading" }));
  useEffect(() => {
    if (page.status !== "loading" || !canReadHistory(getChannel(channelId))) return;
    let live = true;
    const options: ArchivedThreadsOptions = {
      offset: page.offset,
      sortBy: sort === "creation-date" ? "creation_time" : "last_message_time",
      sortOrder: "desc",
      tags: [...tags],
      tagSetting,
    };
    const request = name ? searchThreads(channelId, name, options) : loadArchivedThreads(channelId, options);
    request.then(({ threads, has_more, next_offset }) => {
      if (!live || !canReadHistory(getChannel(channelId))) return;
      const ids = new Set(page.ids);
      for (const thread of threads) ids.add(thread.id);
      setPage({ ids, offset: next_offset, status: has_more ? "more" : "done" });
    }, () => {
      if (live) setPage({ ...page, status: "failed" });
    });
    return () => { live = false; };
  }, [channelId, name, sort, tags, tagSetting, page]);
  return { ...page, load: () => setPage({ ...page, status: "loading" }) };
}

type Preview = Message | null | "failed" | symbol;

function usePostPreviews(channelId: string, guildId: string | undefined, posts: readonly Channel[]) {
  const [previews, setPreviews] = useState(() => new Map<string, Preview>());

  useEffect(() => onReactionChange((id, messageId, change) => {
    if (id !== messageId) return;
    setPreviews((old) => {
      const first = old.get(id);
      if (typeof first === "symbol") {
        const next = new Map(old);
        next.delete(id);
        return next;
      }
      if (!first || first === "failed") return old;
      const updated = change(first);
      return updated === first ? old : new Map(old).set(id, updated);
    });
  }), []);

  useEffect(() => onDispatch(({ t, d }) => {
    if (t !== "MESSAGE_CREATE" && t !== "MESSAGE_DELETE" && t !== "MESSAGE_DELETE_BULK" && t !== "MESSAGE_UPDATE") return;
    const { channel_id: id, id: messageId, ids } = d as { channel_id: string; id?: string; ids?: string[] };
    if (id !== messageId && !ids?.includes(id)) return;
    setPreviews((old) => {
      if (!old.has(id)) return old;
      const next = new Map(old);
      if (t === "MESSAGE_UPDATE") next.delete(id);
      else if (t === "MESSAGE_CREATE") {
        const first = d as Message;
        if (first.author && readablePost(channelId, id)) next.set(id, first);
      } else next.set(id, null);
      return next;
    });
  }), [channelId]);

  useEffect(() => {
    const missing: string[] = [];
    let retained = 0;
    for (const { id } of posts) {
      if (previews.has(id)) retained++;
      else if (readablePost(channelId, id)) missing.push(id);
    }
    if (!missing.length && retained === previews.size) return;
    const batch = Symbol();
    setPreviews((old) => {
      const next = new Map<string, Preview>();
      for (const { id } of posts) {
        const preview = old.get(id);
        if (preview !== undefined) next.set(id, preview);
      }
      for (const id of missing) next.set(id, batch);
      return next;
    });
    if (!missing.length) return;
    const finish = (result: Record<string, ForumPostData> | null) => {
      setPreviews((old) => {
        const updated = new Map(old);
        for (const id of missing) {
          if (old.get(id) !== batch) continue;
          if (!readablePost(channelId, id)) {
            updated.delete(id);
            continue;
          }
          const first = result?.[id]?.first_message;
          updated.set(id, result === null ? "failed" : first?.id === id ? first : null);
        }
        return updated;
      });
    };
    loadForumPosts(channelId, missing).then(finish, () => finish(null));
    if (guildId) {
      const threads = missingForumUnreads(missing);
      if (threads.length) void requestForumUnreads(guildId, channelId, threads).catch((err) => console.warn("Forum unreads unavailable", err));
    }
  }, [channelId, guildId, posts, previews]);

  const retry = () => setPreviews((old) => {
    const next = new Map(old);
    for (const [id, preview] of old) if (preview === "failed") next.delete(id);
    return next;
  });
  return { previews, retry };
}

function Retry({ message, onClick }: { message: string; onClick: () => void }) {
  return <div role="alert">
    <Text color="text-feedback-critical">{message}</Text>
    <Button size="small" variant="secondary" onClick={onClick}>{t("w3ND8L")}</Button>
  </div>;
}

export function ForumPosts({ channel, posts, onOpen, divider }: {
  channel: Channel; posts: readonly Channel[]; onOpen?: (post: Channel, shift: boolean) => void; divider?: number;
}) {
  const Card = gameForum(channel) ? GamePostCard : PostCard;
  const select = useShallow(() => posts.filter(canReadHistory));
  const readable = useAccess(() => select(undefined));
  const { previews, retry } = usePostPreviews(channel.id, channel.guild_id, readable);
  const gallery = useForumOptions(channel).layout === 2;
  const emojis = useGuild(channel.guild_id)?.emojis;
  const roles = useMember(channel.guild_id, useCurrentUser()?.id)?.roles;
  const fallback = useMemo(() => defaultPostReaction(channel.default_reaction_emoji, emojis ?? [], roles ?? []), [channel.default_reaction_emoji, emojis, roles]);
  return <>
    {posts.some(({ id }) => previews.get(id) === "failed") && <Retry message={t("wU1tN4")} onClick={retry} />}
    <div className={gallery ? "forumPosts forumGallery" : "forumPosts"} data-media={channel.type === ChannelType.GUILD_MEDIA || undefined}>
      {posts.map((post, index) => <Fragment key={post.id}>
        {divider === index && <div className="gamePostDivider body-sm/medium">{t("3+LO1w")}</div>}
        <Card post={post} parent={channel} gallery={gallery} fallback={fallback} onOpen={onOpen} preview={previews.get(post.id)} />
      </Fragment>)}
    </div>
  </>;
}

interface SearchStatus { name: string; loading: boolean; count: number }

function ForumResults({ channel, known, name, filter, onResults, focusComposer, onEmpty }: {
  onResults(status: SearchStatus): void;
  channel: Channel;
  known: ReadonlySet<string>;
  focusComposer(): void;
  onEmpty(empty: boolean): void;
  name: string;
  filter: ForumFilter;
}) {
  const history = useCanReadHistory(channel);
  const page = useForumPage(channel.id, name, filter);
  const ids = useMemo(() => {
    if (name) return page.ids;
    const all = new Set(known);
    for (const id of page.ids) all.add(id);
    return all;
  }, [name, known, page.ids]);
  const select = useShallow((ids: ReadonlySet<string>) => {
    const matches: Channel[] = [];
    for (const id of ids) {
      const post = listedPost(id, channel.id);
      if (post) matches.push(post);
    }
    return matches;
  });
  const readable = useAccess(() => select(ids));
  const posts = useMemo(() => filterPosts(readable, filter), [readable, filter]);
  const game = gameForum(channel);
  const groups = game && !name ? gamePostGroups(posts, Date.now()) : undefined;
  useDeadline(groups?.expiresAt ?? Infinity);
  useEffect(() => {
    if (name) onResults({ name, loading: page.status === "loading", count: posts.length });
  }, [name, page.status, posts.length, onResults]);
  const settled = !history || page.status === "done" || page.status === "more" || posts.length > 0;
  useEffect(() => { if (!name && settled && !filter.tags.size) onEmpty(!posts.length); }, [name, settled, posts.length, filter.tags, onEmpty]);
  return <>
    {(history || !name) && <ForumPosts channel={channel} posts={groups?.posts ?? posts} divider={groups?.divider} />}
    {!history ? <div className="forumEmpty"><Text color="text-muted">{tx(name ? "OWZJdS" : "TycmzM", { channelName: channel.name ?? "" })}</Text></div> : <>
    {page.status === "loading" && <div className="forumLoading"><Spinner /></div>}
    {page.status === "failed" && <Retry message={t("+XstB0")} onClick={page.load} />}
    {page.status === "more" && <Button variant="secondary" onClick={page.load}>{t("F4MCUO")}</Button>}
    {page.status === "done" && !posts.length && (game && !name ? <GamePostEmpty channel={channel} tagCount={filter.tags.size} /> :
      name ? <div className="forumEmpty"><ForumIcon size="lg" /><Text variant="heading-lg/semibold">{t("2bfiLk")}</Text></div> :
        isModeratorReportChannel(channel) ? null : <ForumEmpty channel={channel} tagCount={filter.tags.size} focusComposer={focusComposer} />)}
    </>}
  </>;
}

function ForumBrowser({ channel }: { channel: Channel }) {
  const active = useActiveThreads(channel.guild_id ?? "", channel.id);
  const [known, setKnown] = useState(() => new Set(active.map(({ id }) => id)));
  const [opened] = useState(() => idFromTimestamp(Date.now()));
  const me = useCurrentUser()?.id;
  const waiting = useCallback((post: Channel) => post.owner_id !== me && compareIds(post.id, opened) > 0, [me, opened]);
  const [empty, setEmpty] = useState<boolean>();
  const composerRoot = useRef<HTMLDivElement>(null);
  const focusComposer = useCallback(() => {
    const field = composerRoot.current?.querySelector<HTMLElement>(".postForm textarea");
    field?.scrollIntoView({ block: "center" });
    field?.focus();
  }, []);
  const view = useForumOptions(channel);
  const { tags, tagSetting } = view;
  const sort: ForumSort = view.sortOrder === 1 ? "creation-date" : "latest-activity";
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [result, setResult] = useState<SearchStatus>();
  const onSearch = useCallback((value: string, immediate = false) => {
    setQuery(value);
    const term = value.trim();
    setName((old) => immediate || old === term ? term : "");
    setResult((old) => old?.name === term ? old : undefined);
  }, []);
  useEffect(() => {
    const term = query.trim();
    if (!term || term === name) return;
    const timer = setTimeout(() => setName(term), 350);
    return () => clearTimeout(timer);
  }, [query, name]);
  const reports = isModeratorReportChannel(channel);
  const key = `report-to-mod-channel-storage:${channel.id}`;
  const [showResolved, setShowResolved] = useState(() => !reports || readJSON<boolean>(key, true));
  const toggleResolved = () => {
    writeJSON(key, !showResolved);
    setShowResolved(!showResolved);
  };
  const hideArchived = reports && !showResolved && !name;
  const filter = useMemo(() => ({ sort, tags, tagSetting, query, hideArchived }), [sort, tags, tagSetting, query, hideArchived]);

  useEffect(() => {
    const added = active.filter((post) => !known.has(post.id) && !waiting(post));
    if (added.length) setKnown(new Set([...known, ...added.map(({ id }) => id)]));
  }, [active, known, waiting]);
  const pending = active.filter((post) => !known.has(post.id) && waiting(post)).length;

  const composer = <div ref={composerRoot}><PostComposer channel={channel} search={query} result={result} onSearch={onSearch} /></div>;
  return <div className="forumContent">
    {gameForum(channel) ? <GamePostHeader channel={channel}>{composer}</GamePostHeader> : composer}
    <div className="forumFilters">
      <SortButton channel={channel} view={view} showResolved={showResolved} toggleResolved={reports ? toggleResolved : undefined} />
      {!!channel.available_tags?.length && <div className="forumFilterDivider" />}
      <TagFilter channel={channel} selected={tags} onChange={(next) => setForumOptions(channel.id, { tags: next })} />
    </div>
    {pending > 0 && !name && <Clickable className="forumNewPosts" onClick={() => setKnown(new Set([...known, ...active.map(({ id }) => id)]))}>
      <Text variant="body-md/medium" color="text-brand">{t("ue1qfM", { count: pending })}</Text>
    </Clickable>}
    {reports ? <ModQueueNotice channel={channel} empty={empty === true && !tags.size && !name} />
      : empty != null && !name && (channel.type === ChannelType.GUILD_MEDIA ? empty && <MediaGuide channel={channel} />
        : <ForumChecklist key={channel.id} channel={channel} hasPosts={!empty} focusComposer={focusComposer} />)}
    <ForumResults key={JSON.stringify([name, sort, tagSetting, hideArchived, ...tags])} channel={channel} known={known} name={name} filter={filter} onResults={setResult} focusComposer={focusComposer} onEmpty={setEmpty} />
  </div>;
}

export function ForumView({ channel }: { channel: Channel }) {
  const readable = !useChannelBarrier(channel, channel.guild_id ?? null);
  const layout = useForumOptions(channel).layout;
  const scroller = useTabScroller(!readable ? null : layout === 2 ? "grid" : "list");
  const account = useCurrentUser();
  return <div className="forumView">
    <ChannelHeader channel={channel} />
    <div className="forumMain">
      <Scroller ref={scroller} className="forumScroller" type="auto">
        {readable && <div className="forumNotice"><ChannelListNotice channel={channel} /></div>}
        {readable ? <ForumBrowser key={`${account?.id}:${channel.id}`} channel={channel} /> :
          <div className="forumEmpty"><Text>{tx("TycmzM", { channelName: channel.name ?? "" })}</Text></div>}
      </Scroller>
      {readable && <ForumSidebar channel={channel} />}
    </div>
  </div>;
}
