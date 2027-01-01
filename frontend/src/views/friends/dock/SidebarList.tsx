import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Avatar, Button, MenuPositionContext, Popout, Scroller, Text, Tooltip, cx, type MenuPosition } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { canOpenGameProfile, canonicalGameId, gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import type { Activity, VoiceState } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { ChatIcon, ChevronSmallDownIcon, ChevronSmallRightIcon, FriendsIcon, GameControllerIcon, MoreHorizontalIcon, MusicIcon, ScreenIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getCachedGame, useGameRecord } from "@/stores/actions/statusGames";
import { getApplication, isApplicationRestricted } from "@/stores/applications";
import { getOnlineDevice } from "@/stores/presence";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { applicationAssetURL, applicationIconURL, avatarDecorationURL, userAvatarURL } from "@/utils/cdn";
import { discordMediaURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { openGameProfile } from "@/views/gameProfile/open";
import { DMNameplate, useDMNameplateEligible } from "@/views/guilds/DMIdentity";
import { activityText, ActivityType } from "@/views/members/activity";
import { StatusEmoji } from "@/views/members/ActivityStatus";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { StyledName } from "@/views/profile/StyledName";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { canMessage, messageFriend, sameFriend, type SidebarOwner } from "./sidebarData";
import { groupFriends, searchFriends, searchTerm, type FriendSection, type SidebarFriend, type SidebarOptions } from "./sidebarModel";
import { VoiceButton, VoiceIcon, VoiceSection } from "./SidebarVoice";

function imageSource(activity: Activity, app?: ApplicationRecord) {
  const image = activity.assets?.large_image ?? activity.assets?.small_image;
  if (image && /^spotify:[A-Za-z0-9]+$/.test(image)) return proxied(`https://i.scdn.co/image/${image.slice(8)}`);
  if (image?.startsWith("mp:external/")) return proxied(discordMediaURL(`https://media.discordapp.net/${image.slice(3)}`));
  return applicationAssetURL(activity.application_id, image, 64) ?? (app?.icon && /^[\w-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon, 64) : undefined);
}

function ActivityImage({ activity }: { activity: Activity }) {
  const app = usePublicActivity(snowflake(activity.application_id) ? activity.application_id : undefined);
  const me = useCurrentUser();
  if (app && isApplicationRestricted(app, me?.nsfw_allowed)) return null;
  const src = imageSource(activity, app);
  return src ? <img className="fsb-art" width={32} height={32} alt="" src={src} loading="lazy" /> : null;
}

function duration(start: number, now: number) {
  const seconds = Math.max(0, Math.round((now - start) / 1000));
  if (seconds < 3600) return t("XIGt+W", { minutes: Math.max(1, Math.floor(seconds / 60)) });
  if (seconds < 86400) return t("rhY1Rs", { hours: Math.floor(seconds / 3600) });
  if (seconds < 2592000) return t("GBLpQ8", { days: Math.floor(seconds / 86400) });
  if (seconds < 31104000) return t("XzBNbS", { months: Math.floor(seconds / 2592000) });
  return t("I1E8p6", { years: Math.floor(seconds / 31104000) });
}

function useDuration(start?: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!start) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 60000 - Math.max(0, Date.now() - start) % 60000);
    return () => clearTimeout(timer);
  }, [start, now]);
  return start ? duration(start, now) : undefined;
}

function useSubtitle(row: SidebarFriend, owner: SidebarOwner, gameSection: boolean, inGroup: boolean, animate: boolean) {
  const activity = row.game ?? row.listening ?? row.activities[0];
  const state: (VoiceState & { connected_at?: number }) | undefined = row.voice?.state;
  const voice = !inGroup && row.voice;
  const start = activity?.timestamps?.start;
  const elapsed = useDuration(start);
  const connected = useDuration(inGroup && !activity && state?.connected_at ? state.connected_at * 1000 : undefined);
  if (voice) return { icon: <VoiceIcon small channel={voice.channel} />, color: "text-voice-connected",
    text: row.game && elapsed ? t("KddZZf", { duration: elapsed }) : t("8ALChp") };
  const fallback = connected ? { icon: null, color: "text-voice-connected", text: connected } : undefined;
  if (!activity) return fallback;
  const type = activity.type;
  const gaming = type === ActivityType.PLAYING || type === ActivityType.COMPETING;
  const custom = type === ActivityType.CUSTOM_STATUS;
  const Icon = gaming ? GameControllerIcon : type === ActivityType.LISTENING ? MusicIcon : type === ActivityType.WATCHING ? ScreenIcon : null;
  if (!Icon && !custom) return fallback;
  const mode = activity.status_display_type;
  const raw = custom ? activity.state ?? (activity.emoji ? "" : null) : gameSection && (mode == null || mode === 0) ? activity.details ?? activity.state :
    mode === 1 && activity.state ? activity.state : mode === 2 && activity.details ? activity.details : activityText(activity).text;
  if (raw == null) return fallback;
  const text = owner.safe(raw);
  return {
    icon: Icon ? <Icon size="xxs" color="var(--icon-voice-connected)" /> : activity.emoji && <StatusEmoji emoji={activity.emoji} animate={animate} className="fsb-emoji" />,
    color: gaming ? "text-voice-connected" : "text-muted",
    text: elapsed ? t("Fb6oNP", { text, duration: elapsed }) : text,
  };
}

interface FriendProps {
  row: SidebarFriend;
  owner: SidebarOwner;
  collapsed: boolean;
  reduced: boolean;
  gameSection?: boolean;
  inGroup?: boolean;
  search?: () => void;
}

function Friend({ row, owner, collapsed, reduced, gameSection = false, inGroup = false, search }: FriendProps) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [profile, setProfile] = useState(false);
  const [menu, setMenu] = useState<MenuPosition>();
  const active = hover || focus || profile || !!menu;
  const animate = active && !reduced;
  const { user, name, offline } = row;
  const plate = useDMNameplateEligible(user, !search && (!collapsed || active));
  const subtitle = useSubtitle(row, owner, gameSection, inGroup, animate);
  const artwork = row.game ? gameSection || !row.game.application_id ? undefined : row.game : row.listening;
  const messaging = canMessage(row);
  const showProfile = !owner.hideNames && messaging;
  function message() {
    if (!sameFriend(owner, row)) return;
    void messageFriend(owner, row);
    search?.();
  }
  function more(event: MouseEvent) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!showProfile || !sameFriend(owner, row)) return;
    setProfile(false);
    setMenu({ x: event.clientX, y: event.clientY });
  }
  const contents = <>
    {plate && <DMNameplate user={user} active animate={animate} />}
    <div className={cx("fsb-identity", !search && offline && "fsb-offline")}>
      <Avatar size={32} aria-hidden src={userAvatarURL(user, animate, 64)} device={search ? getOnlineDevice(user.id) : undefined}
        status={offline && !search ? undefined : presenceToAvatarStatus(row.status)}
        decoration={avatarDecorationURL(user.avatar_decoration_data?.asset, 38, animate)} />
      {!collapsed && <div className="fsb-description">
        <Text variant="body-md/medium" lineClamp={1}><StyledName name={name} styles={user.display_name_styles} effects={active} animated={animate} /></Text>
        {subtitle ? <Text variant="body-xs/medium" color={subtitle.color} className="fsb-subtitle">{subtitle.icon}<span>{subtitle.text}</span></Text> :
          search && !owner.hideNames && <Text variant="body-xs/medium" lineClamp={1} color="text-muted">{owner.safe(user.username)}</Text>}
      </div>}
      {!search && !collapsed && artwork && <ActivityImage activity={artwork} />}
    </div>
  </>;
  const body = <div role="listitem" className={cx("fsb-person", active && "fsb-active", search && "fsb-searchResult")}
    onContextMenu={search ? undefined : more} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onFocus={() => setFocus(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocus(false); }}>
    {search ? <button className="fsb-personMain wc-focus-ring" disabled={!messaging} onClick={message}>{contents}</button> : <>
      <Popout shouldShow={profile} onRequestOpen={() => { if (showProfile && sameFriend(owner, row)) setProfile(true); }} onRequestClose={() => setProfile(false)}
        position="left" spacing={16} ignoreModalClicks renderPopout={({ closePopout }) => showProfile && sameFriend(owner, row) && <UserPopout userId={user.id} onClose={closePopout} />}>
        <button className="fsb-personMain wc-focus-ring" disabled={!showProfile} aria-label={collapsed ? [name, subtitle?.text].filter(Boolean).join(", ") : undefined}>{contents}</button>
      </Popout>
      {!collapsed && <div className="fsb-actions">
        {row.voice && !inGroup && <VoiceButton owner={owner} row={row} channel={row.voice.channel} />}
        {messaging && <Tooltip text={t("oeb1vg")}><Button variant="overlay-secondary" size="small" icon={ChatIcon} aria-label={t("oeb1vg")} onClick={message} /></Tooltip>}
        {showProfile && <Tooltip text={t("PdRCRg")}><Button variant="overlay-secondary" size="small" icon={MoreHorizontalIcon} aria-label={t("PdRCRg")} onClick={more} /></Tooltip>}
      </div>}
      {menu && showProfile && sameFriend(owner, row) && <MenuPositionContext.Provider value={menu}>
        <UserContextMenu user={user} onClose={() => setMenu(undefined)} />
      </MenuPositionContext.Provider>}
    </>}
  </div>;
  return collapsed ? <Tooltip position="left" labelChild={false} text={<><strong>{name}</strong>{subtitle?.text && <div>{subtitle.text}</div>}</>}>{body}</Tooltip> : body;
}

const batchSize = 24;
interface BatchProps extends Omit<FriendProps, "row"> { rows: SidebarFriend[] }

function FriendBatch({ rows, start, ...props }: BatchProps & { start: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(start === 0 || typeof IntersectionObserver === "undefined");
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "600px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const end = Math.min(start + batchSize, rows.length);
  const children = [];
  if (visible) for (let index = start; index < end; index++) {
    const row = rows[index];
    children.push(<Friend key={row.user.id} {...props} row={row} />);
  }
  const height = props.search ? "36px + 2 * var(--space-xs) + var(--space-xxs)" : "34px + 2 * var(--space-xs)";
  return <div ref={ref} style={visible ? undefined : { height: `calc(${end - start} * (${height}))` }}>{children}</div>;
}

function FriendRows({ rows, ...props }: BatchProps) {
  if (rows.length <= batchSize) return rows.map(row => <Friend key={row.user.id} {...props} row={row} />);
  const batches = [];
  for (let start = 0; start < rows.length; start += batchSize) {
    batches.push(<FriendBatch key={start} rows={rows} start={start} {...props} />);
  }
  return batches;
}

function SectionHeader({ section, collapsed, closed, toggle, owner }: {
  section: FriendSection; collapsed: boolean; closed: boolean; toggle(): void; owner: SidebarOwner;
}) {
  const { kind, game, count } = section;
  const me = useCurrentUser();
  const app = usePublicActivity(snowflake(game?.application_id) ? game.application_id : undefined);
  const allowed = app && !isApplicationRestricted(app, me?.nsfw_allowed);
  const gameId = allowed && app ? canonicalGameId(app) : undefined;
  const record = useGameRecord(snowflake(gameId) ? gameId : undefined);
  const canOpen = record && canOpenGameProfile(record, me?.nsfw_allowed === true);
  const art = game && (!app || allowed) && !(record && gameIsRestricted(record, me?.nsfw_allowed === true)) ? imageSource(game, app) : undefined;
  function open() {
    if (!owner.current() || !app || getApplication(app.id) !== app || !record || getCachedGame(record.id) !== record) return;
    const current = getCurrentUser();
    if (current && !isApplicationRestricted(app, current.nsfw_allowed) && canOpenGameProfile(record, current.nsfw_allowed === true)) openGameProfile(record.id, { game: record });
  }
  const name = kind === "active" ? t("TxqPQR") : kind === "online" ? t("WbGtnH") : kind === "offline" ? t("Vv0abJ") : owner.safe(section.label ?? "#");
  const icon = kind === "active" ? <svg className="fsb-dpad" width="16" height="16" viewBox="0 0 14 14" aria-hidden>
    {[0, 270, 180, 90].map(turn => <path key={turn} transform={`rotate(${turn} 6.6667 6.6667)`} d="M8.276 4.057a1.333 1.333 0 0 0 .39-.943V1.333A1.333 1.333 0 0 0 7.333 0H6a1.333 1.333 0 0 0-1.333 1.333v1.781c0 .354.14.693.39.943l1.138 1.138a.667.667 0 0 0 .943 0Z" fill="currentColor" />)}
  </svg> : kind === "online" ? <span className="fsb-online"><FriendsIcon size="xs" color="var(--icon-muted)" /></span> :
    kind === "offline" ? <span className="fsb-status" /> : kind === "letter" ? <Text variant="body-sm/semibold">{name}</Text> :
      art ? <img className="fsb-gameIcon" alt="" src={art} width={18} height={18} /> : <GameControllerIcon size="xs" />;
  const leading = <span className="fsb-leading">{icon}</span>;
  const Chevron = closed ? ChevronSmallRightIcon : ChevronSmallDownIcon;
  const contents = <div className="fsb-eyebrow">
    {canOpen ? <button className="fsb-openGame wc-focus-ring" onClick={open} aria-label={name}>{leading}{!collapsed && <span>{name}</span>}</button> : <>
      {leading}{!collapsed && kind !== "letter" && <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{name}</Text>}
    </>}
    {!collapsed && <>
      {(kind === "game" || kind === "online" || kind === "active") && <Text tag="span" variant="body-sm/medium" color="text-muted" className="fsb-count">{`\u00a0\u00a0\u00b7\u00a0\u00a0${count}`}</Text>}
      <Chevron size="xs" color="var(--icon-muted)" />
      <button className="fsb-sectionToggle wc-focus-ring" aria-expanded={!closed} aria-label={t(closed ? "QcKHvf" : "jsV9yS", { sectionName: name })} onClick={toggle} />
    </>}
  </div>;
  return <div className="fsb-sectionHeader">{collapsed ? <Tooltip text={name} position="left">{contents}</Tooltip> : contents}</div>;
}

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node) || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
  const nodes = event.currentTarget.querySelectorAll<HTMLButtonElement>(".fsb-personMain:enabled, .fsb-sectionToggle, .fsb-channelName, .fsb-join");
  const index = Array.prototype.indexOf.call(nodes, event.target);
  const next = nodes[index + (event.key === "ArrowDown" ? 1 : -1)];
  if (next) { event.preventDefault(); next.focus(); }
}

interface FriendsProps { owner: SidebarOwner; friends: SidebarFriend[] }
export function SidebarList({ owner, friends, options, collapsed, empty }: FriendsProps & { options: SidebarOptions; collapsed: boolean; empty: ReactNode }) {
  const locale = useLocale();
  const reduced = useReducedMotion();
  const sections = useMemo(() => groupFriends(friends, options, locale), [friends, options, locale]);
  const [closed, setClosed] = useState(() => new Set<string>());
  function toggle(key: string) {
    setClosed(previous => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  if (!sections.length) return empty;
  return <Scroller className={cx("fsb-list", reduced && "fsb-static")} fade gutter role="list" aria-label={t("TdEu5X")} onKeyDown={moveFocus}>
    {sections.map(section => {
      const props = { owner, collapsed, reduced, gameSection: section.kind === "game" };
      const hidden = !collapsed && closed.has(section.key);
      return <div className="fsb-section" key={section.key}>
        <SectionHeader owner={owner} section={section} collapsed={collapsed} closed={hidden} toggle={() => toggle(section.key)} />
        {!hidden && <>
          {section.groups.map(group => <VoiceSection key={group.channel.id} group={group} collapsed={collapsed} owner={owner}>
            {group.rows.map(row => <Friend key={row.user.id} {...props} row={row} inGroup />)}
          </VoiceSection>)}
          <FriendRows rows={section.rows} {...props} />
        </>}
      </div>;
    })}
  </Scroller>;
}

export function SearchResults({ owner, friends, query, close }: FriendsProps & { query: string; close(): void }) {
  const reduced = useReducedMotion();
  const term = searchTerm(query);
  const results = useMemo(() => searchFriends(friends, term, owner.hideNames, owner.hideInvites ? owner.safe : undefined), [friends, term, owner]);
  if (!results.length) return <Text className="fsb-info" variant="body-sm/medium" color="text-muted" role="status">{t(term ? "VH2HXW" : "0usxBd")}</Text>;
  return <Scroller className="fsb-results" fade onKeyDown={moveFocus}>
    <Text role="status" variant="body-sm/medium" color="text-muted" className="fsb-resultCount">{t("xIWGxu", { count: results.length })}</Text>
    <div role="list"><FriendRows rows={results} owner={owner} collapsed={false} reduced={reduced} search={close} /></div>
  </Scroller>;
}
