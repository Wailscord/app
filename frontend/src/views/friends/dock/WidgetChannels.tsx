import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Avatar, Badge, MenuPositionContext, Tooltip, cx, type MenuPosition } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, StarIcon, StarOutlineIcon } from "@/icons";
import { channelPath, navigate, threadPath } from "@/router";
import { useSwitcherHistory } from "@/screens/AppShell/switcherHistory";
import {
  getChannel, getChannelUnreadState, getFriendNickname, getStatus, hasUnread, getOnlineDevice, isFriend, isThread,
  useChannelStore, useGuildStore, useMemberStore, usePresenceStore, useReadStateStore, useRelationshipStore,
  useSelectedGuildStore, useTypingStore, useUserGuildSettingsStore, useUserStore, useVoiceStateStore,
} from "@/stores";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { canReadHistory } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { channelIconURL, guildIconURL, userAvatarURL } from "@/utils";
import { openVoiceChat } from "@/views/audio/callShortcuts";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { guildAcronym } from "@/views/guilds/ordering";
import { ChannelContextMenu } from "@/views/menus";
import { UserContextMenu } from "@/views/profile";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { WidgetChannelPreview } from "./WidgetChannelPreview";
import { roomIsCurrent, roomText, widgetRooms, type ChannelTab, type Occupant, type WidgetRoom } from "./widgetChannelAccess";
import { searchChannels } from "./widgetChannelSearch";
import { channelSections, roomTyping, typingShade, type RoomSection } from "./widgetChannelSections";
import { useWidgetFavorites, useWidgetSections } from "./widgetFavorites";
import { loadUserAffinities, useUserAffinities } from "@/stores/userAffinities";
import { useRoomHistory } from "./widgetHistory";
import { WidgetRoomList } from "./WidgetRoomList";
import { occupantCurrent, VoiceAction, VoiceFaces, VoiceRoster, VoiceSubtitle } from "./WidgetVoice";
import "./widgetChannels.css";

interface Props { tab: ChannelTab; close(): void }
interface Menu { room: WidgetRoom; at: MenuPosition; occupant?: Occupant }

function useRooms(tab: ChannelTab) {
  const channels = useChannelStore(s => s.v);
  const guilds = useGuildStore(s => s.v);
  const members = useMemberStore(s => s.v);
  const users = useUserStore(s => s.v);
  const relationships = useRelationshipStore(s => s.v);
  const settings = useUserGuildSettingsStore(s => s.v);
  const read = useReadStateStore(s => s.v);
  const preview = useRolePreviewStore(s => s.v);
  const voice = useVoiceStateStore(s => tab === "voice" ? s.v : 0);
  const session = useVoiceSessionId();
  const gateway = useLurkingStore(s => s.connected);
  const affinities = useUserAffinities(s => s.v);
  useEffect(() => { void loadUserAffinities(); }, []);
  const hidden = useStreamerMode(hidePersonalInformation);
  const invites = useStreamerMode(hideInstantInvites);
  return useMemo(() => widgetRooms(tab), [tab, channels, guilds, members, users, relationships, settings, read, preview, voice, session, gateway, hidden, invites, affinities]);
}

function aliases(room: WidgetRoom, tab: ChannelTab) {
  const values = [room.name, room.channel.id];
  if (room.guild) {
    values.push(roomText(room.guild.name));
    if (tab === "voice") values.push(room.guild.id);
  }
  function person(id: string, username: string, globalName?: string | null) {
    values.push(roomText(username));
    if (globalName) values.push(roomText(globalName));
    const nick = getFriendNickname(id);
    if (nick) values.push(roomText(nick));
  }
  for (const user of room.recipients) person(user.id, user.username, user.global_name);
  for (const { user, name } of room.occupants) {
    if (!isFriend(user.id)) continue;
    values.push(user.id, name);
    person(user.id, user.username, user.global_name);
  }
  return values;
}

function useResults(rooms: Map<string, WidgetRoom>, query: string, tab: ChannelTab) {
  const searching = !!query;
  const index = useMemo(() => {
    if (!searching) return;
    const list = [...rooms.values()];
    return { list, fields: list.map(room => aliases(room, tab)) };
  }, [rooms, searching, tab]);
  const pattern = tab === "messages" && typeof Worker !== "undefined" && /[.*+?^${}()|[\]\\]/.test(query);
  const [results, setResults] = useState<{ index: typeof index; query: string; ids: number[] }>();
  useEffect(() => {
    if (!index || !pattern) return;
    const worker = new Worker(new URL("./widgetChannelRegex.worker.ts", import.meta.url), { type: "module" });
    const auth = useUserStore.getState().authSession;
    function finish(ids: number[]) {
      clearTimeout(timer);
      worker.terminate();
      if (auth === useUserStore.getState().authSession) setResults({ query, index, ids });
    }
    const timer = window.setTimeout(() => finish(searchChannels(query, index.fields, "literal")), 500);
    worker.onmessage = ({ data }: MessageEvent<number[]>) => finish(data);
    worker.postMessage({ query, fields: index.fields });
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [index, pattern, query]);
  return useMemo(() => {
    if (!index) return;
    const ids = pattern ? (results?.index === index && results.query === query ? results.ids : [])
      : searchChannels(query, index.fields, tab === "voice" ? "voice" : "literal");
    return ids.map(id => index.list[id]);
  }, [index, pattern, results, query, tab]);
}

function RoomImage({ room, typing, count, low }: { room: WidgetRoom; typing: string[]; count: number; low: boolean }) {
  const { channel, guild, recipients } = room;
  const direct = channel.type === ChannelType.DM ? recipients[0] : undefined;
  const status = usePresenceStore(() => direct && getStatus(direct.id));
  const device = usePresenceStore(() => direct && !count ? getOnlineDevice(direct.id) : undefined);
  const dots = typing.length > 0 && <span className="wc-room-dots" data-affinity={guild && typingShade(typing[0])}><i /><i /><i /></span>;
  if (guild) {
    const src = guildIconURL(guild, 48);
    const short = guildAcronym(room.name.replaceAll(/[-_]+/g, " ")).slice(0, 3);
    return <span className="wc-room-image" aria-hidden>
      {src ? <img className="wc-room-emblem" src={src} alt="" /> : <span className="wc-room-emblem">{guildAcronym(roomText(guild.name)).slice(0, 3)}</span>}
      {dots || <span className="wc-room-initials" data-size={short.length}>{short}</span>}
    </span>;
  }
  return <span className="wc-room-image" aria-hidden>
    {direct ? <Avatar src={userAvatarURL(direct, false, 64)} size={32} status={dots || count || !status ? null : presenceToAvatarStatus(status)} device={device} />
      : recipients.length > 1 && !channel.icon ? <span className="wc-room-group">{recipients.slice(0, 2).map(user =>
        <Avatar key={user.id} src={userAvatarURL(user, false, 40)} size={20} />)}</span> : <Avatar src={channelIconURL(channel, 64)} size={32} />}
    {count > 0 ? <Badge count={count} lowImportance={low} /> : dots}
  </span>;
}

interface RowProps extends Props {
  room: WidgetRoom;
  current(): boolean;
  showMenu(menu: Menu): void;
  expanded: boolean;
  expand(show: boolean): void;
  favorite: boolean;
  star(): void;
  flash: boolean;
}

function RoomRow({ tab, room, close, current, showMenu, expanded, expand, favorite, star, flash }: RowProps) {
  const { channel, guild, occupants } = room;
  const voice = tab === "voice";
  const connected = useLiveVoice(s => voice && s.call?.channelId === channel.id);
  const readable = canReadHistory(channel);
  const { mentionCount, highImportanceMentionCount } = getChannelUnreadState(channel.id);
  const count = readable ? mentionCount : 0;
  const unread = !voice && hasUnread(channel.id);
  const typing = roomTyping(room);
  const occupied = voice && occupants.length > 0;
  const visible = occupied && expanded;
  const Chevron = visible ? ChevronSmallDownIcon : ChevronSmallRightIcon;
  const Star = favorite ? StarIcon : StarOutlineIcon;
  const starLabel = t(favorite ? "dvUElD" : "iK1QsY");
  function menu(event: MouseEvent, occupant?: Occupant) {
    event.preventDefault();
    event.stopPropagation();
    if (!current() || occupant && !occupantCurrent(occupant)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    showMenu({ room, occupant, at: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: bounds.left, y: bounds.bottom } });
  }
  function chat() {
    const latest = getChannel(channel.id);
    if (!latest || !current() || !canReadHistory(latest)) return;
    if (voice) openVoiceChat(latest);
    else navigate(guild && channel.parent_id && isThread(channel) ? threadPath(guild.id, channel.parent_id, channel.id) : channelPath(guild?.id ?? null, channel.id));
    close();
  }
  function key(event: KeyboardEvent) {
    if (voice && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      chat();
    } else if (occupied && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      if (current()) expand(event.key === "ArrowRight");
    }
  }
  const status = count ? t("3l1GOx", { mentionCount: count }) : unread ? t("x5zAGZ") : undefined;
  return <div className="wc-room-row" data-room-channel={channel.id}>
    <div className={cx("wc-room-line", flash && "wc-room-flash")} onContextMenu={event => menu(event)}>
      <button className="wc-room-main" type="button" data-room-target aria-haspopup="menu" aria-expanded={occupied ? visible : undefined}
        aria-label={status ? `${room.name}, ${status}` : room.name} aria-keyshortcuts={voice && readable ? "Control+Enter Meta+Enter" : undefined}
        onKeyDown={key} onClick={event => {
          if (!voice || !occupied && !event.detail) chat();
          else if (occupied && event.detail <= 1 && current()) expand(!visible);
        }} onDoubleClick={voice ? chat : undefined}>
        {unread && <span className="wc-room-unread" />}
        <RoomImage room={room} typing={typing} count={count} low={!highImportanceMentionCount} />
        <span className="wc-room-copy">
          <span className="wc-room-title body-sm/medium" data-connected={connected || undefined} data-strong={unread || !!count || undefined}>
            {guild && <ChannelIcon channel={channel} guild={guild} />}<span dir="auto">{room.name}</span>
          </span>
          <span className="wc-room-subtitle body-xs/normal">{voice ? <VoiceSubtitle room={room} /> : <WidgetChannelPreview room={room} typing={typing} />}</span>
        </span>
        {!voice && count > 0 && <Badge count={count} />}
        {occupied && !visible && <VoiceFaces room={room} />}
      </button>
      {(!occupied || visible) && channel.type !== ChannelType.DM && <div className={cx("wc-room-actions", !visible && "wc-room-hover")}>
        {voice && <VoiceAction room={room} current={current} expand={() => expand(true)} />}
        <Tooltip text={starLabel}><button type="button" className="wc-room-action wc-room-star" aria-label={starLabel} aria-pressed={favorite}
          onClick={() => { if (current()) star(); }}><Star size="sm" /></button></Tooltip>
      </div>}
      {occupied && <Chevron className="wc-room-chevron" size="xxs" />}
    </div>
    {visible && <VoiceRoster room={room} current={current} menu={menu} />}
  </div>;
}

function RoomMenu({ menu, close }: { menu: Menu; close(): void }) {
  const { channel, recipients } = menu.room;
  const user = menu.occupant?.user ?? (channel.type === ChannelType.DM ? recipients[0] : undefined);
  return <MenuPositionContext.Provider value={menu.at}>
    {user ? <UserContextMenu user={user} guildId={channel.guild_id} channelId={channel.id} onClose={close} /> :
      <ChannelContextMenu channel={channel} onClose={close} />}
  </MenuPositionContext.Provider>;
}

function useQuery() {
  const [query, change] = useState("");
  const [search, setSearch] = useState("");
  const previous = useRef(0);
  useLayoutEffect(() => {
    const apply = () => { setSearch(query.trim()); previous.current = query ? Date.now() : 0; };
    const delay = 100 - (Date.now() - previous.current);
    if (!query || delay <= 0) return apply();
    const timer = setTimeout(apply, delay);
    return () => clearTimeout(timer);
  }, [query]);
  return { query, change, search };
}

function ChannelList({ tab, close }: Props) {
  const { ids, toggle, added } = useWidgetFavorites(tab);
  const sections = useWidgetSections(tab);
  const rooms = useRooms(tab);
  const account = useUserStore(s => s.currentUserId);
  const auth = useUserStore(s => s.authSession);
  const history = useRoomHistory();
  const switcher = useSwitcherHistory(s => s.channels);
  const lastGuild = useSelectedGuildStore(s => s.lastGuildId);
  const currentVoice = useLiveVoice(s => s.call?.channelId);
  const generation = useLurkingStore(s => s.generation);
  const query = useQuery();
  const [expanded, setExpanded] = useState(() => new Set<string>());
  const [menu, showMenu] = useState<Menu>();
  const reduced = useReducedMotion();
  const typing = useTypingStore(s => s.v);
  const results = useResults(rooms, query.search, tab);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const voice = tab === "voice";
  const groups: RoomSection[] = useMemo(() => results
    ? [{ key: "SEARCH_RESULTS", title: t(voice ? "DUIbKP" : "HGimIS"), count: results.length, rooms: results }]
    : channelSections({ rooms, tab, history, favorites: ids, switcher, currentVoice, lastGuild, now, collapsed: sections.collapsed }),
  [results, voice, rooms, tab, history, ids, switcher, currentVoice, lastGuild, now, sections.collapsed, typing]);
  const favorites = useMemo(() => new Set(ids), [ids]);
  let recent: string | undefined, timestamp = 0;
  const time = Date.now();
  for (const id of ids) {
    const at = added.get(id);
    if (at && at > timestamp && at <= time && time - at <= 1000) { recent = id; timestamp = at; }
  }
  const current = (room: WidgetRoom) => {
    const user = useUserStore.getState();
    return !!account && user.currentUserId === account && !!auth && user.authSession === auth &&
      generation === useLurkingStore.getState().generation && roomIsCurrent(room, tab);
  };
  const validMenu = menu && current(menu.room) && (!menu.occupant || occupantCurrent(menu.occupant));
  useEffect(() => { if (menu && !validMenu) showMenu(undefined); }, [menu, validMenu]);
  return <>
    <WidgetRoomList tab={tab} groups={groups} expanded={expanded} sections={sections} recent={recent} {...query} reduced={reduced}>
      {(room, group) => {
        const id = room.channel.id;
        return <RoomRow room={room} tab={tab} close={close} current={() => current(room)} showMenu={showMenu}
          expanded={expanded.has(id)} expand={show => setExpanded(previous => {
            if (previous.has(id) === show) return previous;
            const next = new Set(previous);
            if (show) next.add(id); else next.delete(id);
            return next;
          })} favorite={favorites.has(id)} star={() => toggle(id)}
          flash={!reduced && recent === id && !!room.guild && group === "FAVORITES"} />;
      }}
    </WidgetRoomList>
    {validMenu && menu && <RoomMenu menu={menu} close={() => showMenu(undefined)} />}
  </>;
}

export function WidgetChannels({ tab, close }: Props) {
  const account = useUserStore(s => s.currentUserId);
  const auth = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  const hidden = useStreamerMode(hidePersonalInformation);
  const invites = useStreamerMode(hideInstantInvites);
  return account && auth ? <ChannelList key={`${account}:${generation}:${tab}:${hidden}:${invites}`} tab={tab} close={close} /> : null;
}
