import { useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Scroller, SearchBar, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, CircleXIcon } from "@/icons";
import { AppService } from "@/platform/native";
import { useDataConsents } from "@/stores/actions/consent";
import { getChannel, isVoiceChannel, useChannelStore } from "@/stores/channel";
import { channelBarrier, isChannelListed, subscribeAgreements } from "@/stores/channelAccess";
import { privateChannelAllowed } from "@/stores/channelActivity";
import { readJSON, writeJSON } from "@/stores/core";
import { isJoinedGuild, useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember, useMemberStore } from "@/stores/member";
import { getActivities, getStatus, useActivities, useStatus } from "@/stores/presence";
import { getRelationship, isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getRolePreview, useRolePreviewStore } from "@/stores/rolePreview";
import { useSelectedChannelId } from "@/stores/selected";
import { getUser, useUserStore } from "@/stores/user";
import { useUserGuildSettingsStore } from "@/stores/userGuildSettings";
import { setting, useUserSetting } from "@/stores/userSettings";
import { currentVoiceParticipant, voiceInviteChannel } from "@/stores/voiceInvites";
import { getDiscoverableVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import type { FriendRow } from "../filter";
import { useFriendRows } from "../useFriendRows";
import { usePeopleGroups } from "./peopleGroups";
import { useWidgetFavorites, useWidgetSections } from "./widgetFavorites";
import { peopleSections, searchPeople, type FriendGroup, type PeopleSection, type Person } from "./widgetPeopleModel";
import { useFriendGames } from "@/stores/friendGames";
import { WidgetPeopleRow } from "./WidgetPeopleRow";
import "./widgetPeople.css";

function visibleVoice(account: string, id: string) {
  const state = getDiscoverableVoiceState(id);
  if (!state?.channel_id || state.user_id !== id || !state.session_id) return;
  const channel = getChannel(state.channel_id);
  if (!channel || (channel.guild_id ?? null) !== (state.guild_id ?? null)) return;
  const guildId = channel.guild_id;
  if (!guildId) return privateChannelAllowed(channel, account) && channel.recipient_ids?.includes(id) ? channel : undefined;
  if (getRolePreview(guildId) || !isVoiceChannel(channel) || !isChannelListed(channel) || !currentVoiceParticipant(state)) return;
  return voiceInviteChannel({ guildId, channelId: channel.id, channelType: channel.type });
}

type Order = Awaited<ReturnType<typeof AppService.friendsWidgetOrder>>;

function useOrder(account: string, hideNames: boolean) {
  const sessionId = useLurkingStore(s => s.sessionId);
  const auth = useUserStore(s => s.authSession);
  const allowed = useDataConsents(s => !s.saving && !!s.values?.personalization);
  const revision = useRelationshipStore(s => s.v);
  const [order, setOrder] = useState<Order>(null);
  useLayoutEffect(() => {
    setOrder(null);
    if (!allowed || hideNames || !sessionId) return;
    let live = true;
    void AppService.friendsWidgetOrder(account, sessionId).then(value => {
      if (live) setOrder(value);
    }, () => { });
    return () => { live = false; };
  }, [account, auth, sessionId, allowed, hideNames, revision]);
  return allowed && !hideNames ? order : null;
}

function useSections(account: string, groups: readonly FriendGroup[], favorites: readonly string[], hideNames: boolean, redact: (text: string) => string,
  order: Order, showSuggestions: boolean) {
  const { rows } = useFriendRows();
  const channels = useChannelStore(s => s.v);
  const guilds = useGuildStore(s => s.v);
  const members = useMemberStore(s => s.v);
  const voice = useVoiceStateStore(s => s.v);
  const roles = useRolePreviewStore(s => s.v);
  const settings = useUserGuildSettingsStore(s => s.v);
  const [agreements, changed] = useReducer((v: number) => v + 1, 0);
  useLayoutEffect(() => subscribeAgreements(changed), []);
  const selected = useSelectedChannelId();
  const connected = useLiveVoice(s => s.call?.channelId);
  const status = useStatus(account);
  const shared = useUserSetting(() => setting("status", "showCurrentGame") !== false);
  const primary = useActivities(account)[0];
  const activity = !hideNames && shared && status !== "invisible" && status !== "offline" && primary?.name && primary.application_id ? primary : undefined;
  const sections = useMemo(() => {
    const context = getChannel(connected ?? selected);
    const guild = context?.guild_id;
    const names = guild && isJoinedGuild(guild) && !getRolePreview(guild) && !channelBarrier(context, guild);
    const suggestions = showSuggestions ? order?.suggestions : undefined;
    const extra: FriendRow[] = [];
    if (suggestions) for (const id of Object.keys(suggestions)) {
      const user = getUser(id);
      if (user && !getRelationship(id)) extra.push({ user, relationship: { id, user, type: 0, nickname: null },
        status: getStatus(id), activities: getActivities(id) });
    }
    return peopleSections(extra.length ? [...rows, ...extra] : rows, {
      account, app: activity?.application_id, groups, favorites, hideNames, redact, rank: order?.friends, suggestions,
      ignored: id => !snowflake(id) || isBlockedOrIgnored(id),
      member: id => names ? getMember(guild, id) : undefined,
      voice: id => visibleVoice(account, id),
    });
  }, [rows, channels, guilds, members, voice, roles, settings, agreements, selected, connected, account, activity, groups, favorites, hideNames, redact, order, showSuggestions]);
  return { sections, activityName: redact(activity?.name ?? "") };
}

function heading(section: PeopleSection, activity: string, redact: (text: string) => string) {
  switch (section.key) {
    case "FAVORITES": return t("GKTlS6");
    case "FRIEND_REQUESTS": return t("xxFCW8", { count: section.rows.length });
    case "SUGGESTIONS": return t("qm9dSj");
    case "SAME_ACTIVITY": return activity;
    case "IN_GAME": return t("trKJoT");
    case "ACTIVITIES": return t("TxqPQR");
    case "ONLINE": return t("WbGtnH");
    case "OFFLINE": return t("Vv0abJ");
    default: return redact(section.group?.name ?? "");
  }
}

const headerHeight = 40, rowHeight = 50, padding = 8;
interface Item { top: number; section: PeopleSection; person?: Person }

function layout(sections: readonly PeopleSection[], collapsed: (key: string) => boolean) {
  let height = 0;
  const items: Item[] = [];
  for (const section of sections) {
    items.push({ top: height, section });
    height += headerHeight;
    const compact = collapsed(section.key);
    if (compact && !section.group && section.key !== "FAVORITES") continue;
    for (const person of section.rows) {
      if (compact && person.offline) continue;
      items.push({ top: height, section, person });
      height += rowHeight;
    }
  }
  return { items, height: height + padding };
}

function unchanged(text: string) { return text; }

interface Viewport {
  items: Item[];
  height: number;
  children: (item: Item, index: number) => ReactNode;
  favorites: { ids: readonly string[]; added: ReadonlyMap<string, number> };
  reorder: (source: FriendGroup, destination: { target: FriendGroup; before: boolean }) => void;
  shown: readonly PeopleSection[];
  query: string;
}

function PeopleViewport({ items, height, favorites, reorder, shown, query, children }: Viewport) {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const measure = () => setView({ top: node.scrollTop, height: node.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [query]);
  const lastStar = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || items[0]?.section.key !== "FAVORITES") return;
    const now = Date.now();
    let newest = 0, favorite: string | undefined;
    for (const id of favorites.ids) {
      const at = favorites.added.get(id);
      if (at && at > newest && now >= at && now - at <= 1000) { newest = at; favorite = id; }
    }
    if (!favorite || newest === lastStar.current) return;
    lastStar.current = newest;
    const target = items.find(row => row.section.key === "FAVORITES" && row.person?.user.id === favorite);
    node.scrollTop = target ? Math.max(0, target.top - padding) : 0;
  }, [items, favorites.ids, favorites.added]);

  const pendingFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = pendingFocus.current;
    if (index == null) return;
    pendingFocus.current = null;
    scroller.current?.querySelector<HTMLElement>(`[data-people-index="${index}"] [data-people-focus]`)?.focus({ preventScroll: true });
  }, [view]);
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    const node = (event.target as HTMLElement).closest<HTMLElement>("[data-people-index]");
    if (!node) return;
    const index = Number(node.dataset.peopleIndex);
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (event.altKey && step) {
      const item = items[index];
      if (item?.person || !item?.section.group || query.trim()) return;
      event.preventDefault();
      const visible = shown.filter(section => section.group);
      const target = visible[visible.indexOf(item.section) + step]?.group;
      if (target) reorder(item.section.group, { target, before: step < 0 });
      return;
    }
    const next = step ? index + step : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
    const item = items[next];
    if (!item) return;
    event.preventDefault();
    const list = event.currentTarget;
    const bottom = item.top + (item.person ? rowHeight : headerHeight);
    if (item.top < list.scrollTop) list.scrollTop = item.top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    pendingFocus.current = next;
    setView({ top: list.scrollTop, height: list.clientHeight });
  }

  const visible = [];
  const top = Math.min(view.top, Math.max(height - view.height, 0));
  for (let index = Math.max(0, Math.floor(top / rowHeight) - 5); index < items.length; index++) {
    const item = items[index];
    if (item.top > top + view.height + 200) break;
    if (item.top >= top - 250) visible.push(children(item, index));
  }
  return <Scroller ref={scroller} className="wpeople-list" role="list" data-list-id="friends-popout" aria-label={t("TdEu5X")} onKeyDown={move}
    onScroll={event => setView({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}>
    {items.length ? <div className="wpeople-content" style={{ height }}>{visible}</div>
      : <Text className="wpeople-empty" variant="body-md/normal" color="text-muted" role="status">{t("7sW4h1")}</Text>}
  </Scroller>;
}

function usePeopleSearch() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const lastSearch = useRef(0);
  useLayoutEffect(() => {
    const apply = () => { setSearch(query); lastSearch.current = query ? Date.now() : 0; };
    const delay = 100 - (Date.now() - lastSearch.current);
    if (delay <= 0 || !query) { apply(); return; }
    const timer = setTimeout(apply, delay);
    return () => clearTimeout(timer);
  }, [query]);
  return { query, setQuery, search };
}

function PeopleList({ account, generation, close }: { account: string; generation: number; close: () => void }) {
  const auth = useUserStore(s => s.authSession);
  const hideNames = useStreamerMode(hidePersonalInformation);
  const censor = useStreamerMode(hideInstantInvites);
  const redact = censor ? redactInvites : unchanged;
  const reduced = useReducedMotion();
  function current() {
    const session = useLurkingStore.getState(), user = useUserStore.getState(), privacy = useStreamerMode.getState();
    return session.connected && session.generation === generation && user.currentUserId === account && user.authSession === auth &&
      hidePersonalInformation(privacy) === hideNames && hideInstantInvites(privacy) === censor;
  }
  useFriendGames();
  const { query, setQuery, search } = usePeopleSearch();
  const groups = usePeopleGroups(account, current, !!query.trim());
  const order = useOrder(account, hideNames);
  const preference = `overlay-friends-popout-settings:${account}`;
  const [suggest, setSuggest] = useState(() => readJSON<{ showSuggestions?: boolean } | null>(preference, null)?.showSuggestions !== false);
  const favorites = useWidgetFavorites("friends", order?.friends);
  const { collapsed, toggle } = useWidgetSections("friends");
  const { sections, activityName } = useSections(account, groups.groups, favorites.ids, hideNames, redact, order, suggest);
  const shown = useMemo(() => searchPeople(sections, search, hideNames, redact), [sections, search, hideNames, redact]);
  const { items, height } = useMemo(() => layout(shown, collapsed), [shown, collapsed]);
  function render({ section, person, top }: Item, index: number) {
    const group = section.group;
    const compact = collapsed(section.key);
    const title = person ? "" : heading(section, activityName, redact);
    const count = section.rows.length;
    const Chevron = compact ? ChevronSmallRightIcon : ChevronSmallDownIcon;
    const stamp = person && section.key === "FAVORITES" ? favorites.added.get(person.user.id) : undefined;
    const age = stamp == null ? Infinity : Date.now() - stamp;
    return <div key={person ? `${section.key}:${person.user.id}:${person.relationship.type}` : section.key}
      className="wpeople-item" style={{ top }} role="listitem" aria-posinset={index + 1} aria-setsize={items.length}
      data-people-index={index} data-section={section.key}>
      {person ? <WidgetPeopleRow person={person} current={current} account={account} close={close} toggle={favorites.toggle}
        recent={!reduced && age >= 0 && age <= 1000} /> :
        <button type="button" className="wpeople-section wc-focus-ring body-sm/medium" data-people-focus
          {...(group && groups.handle(group))} aria-keyshortcuts={group && !query.trim() ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          aria-label={t("Uaqbke", { title, count })} aria-expanded={!compact} onClick={() => { if (current()) toggle(section.key); }}>
          <span dir="auto">{compact && section.key !== "FRIEND_REQUESTS" ? `${title} (${count})` : title}</span>
          <Chevron size="xxs" color="currentColor" />
        </button>}
      {!person && section.key === "SUGGESTIONS" && <Tooltip text={t("N86XcP")}><button type="button"
        className="wpeople-remove wc-focus-ring" aria-label={t("N86XcP")} onClick={() => {
          if (!current()) return;
          setSuggest(false);
          writeJSON(preference, { showSuggestions: false });
        }}><CircleXIcon size="xs" /></button></Tooltip>}
    </div>;
  }
  return <div className="wpeople">
    <SearchBar className="wpeople-search" query={query} onChange={setQuery} onClear={() => setQuery("")} placeholder={t("lLDtTK")} size="md" />
    <PeopleViewport items={items} height={height} favorites={favorites} reorder={groups.reorder} shown={shown} query={query}>
      {render}
    </PeopleViewport>
    {groups.editor}
  </div>;
}

export function WidgetPeople({ close }: { close: () => void }) {
  const account = useUserStore(s => s.currentUserId);
  const generation = useLurkingStore(s => s.generation);
  const connected = useLurkingStore(s => s.connected);
  const hidden = useStreamerMode(hidePersonalInformation);
  const censor = useStreamerMode(hideInstantInvites);
  if (!account || !connected) return null;
  return <PeopleList key={`${account}:${generation}:${hidden}:${censor}`} account={account} generation={generation} close={close} />;
}
