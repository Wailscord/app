import { cloneElement, isValidElement, useEffect, useLayoutEffect, useState, type ReactElement } from "react";
import { Avatar, Button, Popout, Scroller, Text, Tooltip, type PopoutProps } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { canonicalGameId, canOpenGameProfile, type ApplicationRecord, type GameRecord } from "@/discord/games";
import { spotifyParty } from "@/discord/spotify";
import { streamGame } from "@/discord/streamRequest";
import type { Activity, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon, EyePlusIcon, GroupIcon, ScreenArrowIcon, TopicsIcon, UnknownGameIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCachedGameVersion, useGameRecord } from "@/stores/actions/statusGames";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getPublicActivity, loadApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { menuActivityInstance } from "@/stores/channelActivity";
import { roomLeader } from "@/stores/channelRooms";
import { useGuildExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useMember } from "@/stores/member";
import { getStatus, useOnlineDevice, usePresenceStore } from "@/stores/presence";
import { useRelationshipStore } from "@/stores/relationship";
import { useRolePreview } from "@/stores/rolePreview";
import { getCurrentUser, getCurrentUserId, useCurrentUser, useUserStore } from "@/stores/user";
import { useVoiceInviteState, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { applicationAssetURL, applicationIconURL, avatarDecorationURL, displayAvatarURL } from "@/utils/cdn";
import { discordMediaURL } from "@/utils/externalURL";
import { displayName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { AskToStreamButton, nonGameStreams, streamRequestAction } from "@/views/audio/AskToStream";
import { useStreamWatch } from "@/views/audio/useStreamWatch";
import { partySize } from "@/views/chat/accessories/gameInvite";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { ActivityGifts } from "@/views/gameProfile/commerce/CallGift";
import { openGameProfile } from "@/views/gameProfile/open";
import { ActivityType, activityIcon, isStreaming } from "@/views/members/activity";
import { useStreamPreview } from "@/views/members/activity/ActivityRoom";
import { ActivityButtons, SpotifyCard } from "@/views/profile/activities";
import { boardGameAsset } from "@/views/profile/boardMedia";
import { ProfileGameActions } from "@/views/profile/ProfileGameActions";
import { StyledName } from "@/views/profile/StyledName";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { RoomPreview } from "./ChannelActivityPreview";
import { UserServerTag } from "./ServerTag";
import { currentVoiceUser, firstDesktopGame, participantRoom, visibleVoiceActivity, visibleVoiceGame, voiceActivities, voiceHover, voicePresence, type VoiceParticipant } from "./voiceUserActivities";
import "./voiceUserPreview.css";

function gameImage(app: ApplicationRecord, game?: GameRecord) {
  const icon = game && boardGameAsset(game.id, game.media?.icon, 64);
  return icon ?? (app.icon && /^[\w-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon, 64) : undefined);
}

function DesktopIcon({ id }: { id: string }) {
  const app = usePublicActivity(id);
  const gameId = app && canonicalGameId(app);
  const game = useGameRecord(snowflake(gameId) ? gameId : undefined);
  const [failed, setFailed] = useState<string>();
  useCurrentUser();
  if (!app || !visibleVoiceGame(app)) return null;
  const src = gameImage(app, game);
  const label = t("Sq9xJ7", { game: app.name });
  return <Tooltip text={label}><span className="vu_icon vu_iconTooltipContainer" role="img" aria-label={label}>
    {src && failed !== src ? <img className="vu_icon vu_gameIcon" alt="" src={src} onError={() => setFailed(src)} /> :
      <UnknownGameIcon size="xs" color="currentColor" />}
  </span></Tooltip>;
}

export function VoiceActivityIcons(props: VoiceParticipant) {
  const { channel, user, rooms } = props;
  const permitted = () => currentVoiceUser(props);
  useVoiceSessionId();
  useLurkingStore(s => s.generation);
  useVoiceStateStore(() => getVoiceState(channel.guild_id, user.id));
  useRelationshipStore(permitted);
  useStreamerMode(s => s.enabled);
  const rolePreview = useRolePreview(channel.guild_id);
  const allowed = useAccess(permitted) && !rolePreview;
  const activities = usePresenceStore(() => allowed ? voicePresence(user.id, channel.guild_id) : undefined);
  const game = activities && firstDesktopGame(activities, Date.now());
  useDeadline(game?.timestamps?.end ?? Infinity);
  if (!allowed) return null;
  const room = rooms.find(r => participantRoom(props, r));
  return <>
    {room && <Tooltip text={room.app.name || t("2YCamo")}><span className="vu_icon vu_iconTooltipContainer" role="img"><AppsIcon size="xs" color="currentColor" /></span></Tooltip>}
    {game?.application_id && <DesktopIcon id={game.application_id} />}
  </>;
}

function ActivityTime({ start, activity }: { start: number; activity: Activity }) {
  const [now, update] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => update(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const total = Math.max(0, Math.floor((now - start) / 1000));
  const hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60, seconds = total % 60;
  const label = [t("iXLF9W", { minutes }), t("geSp4K", { seconds })];
  if (hours) label.unshift(t("xCjYxK", { hours }));
  const Icon = activityIcon(activity);
  return <span className="vu-time" role="timer" aria-label={label.join(", ")}>
    {Icon && <Icon size="xxs" color="currentColor" />}
    {hours ? `${hours}:${String(minutes).padStart(2, "0")}` : minutes}:{String(seconds).padStart(2, "0")}
  </span>;
}

function PresenceDetails({ activity, current, close }: { activity: Activity; current(): boolean; close(): void }) {
  const { type, name, details, party, state, assets, timestamps, application_id: id } = activity;
  const app = id ? getPublicActivity(id) : undefined;
  const playing = type === ActivityType.PLAYING;
  const gameId = playing && app && canonicalGameId(app);
  const game = useGameRecord(snowflake(gameId) ? gameId : undefined);
  const me = useCurrentUser();
  const open = game && canOpenGameProfile(game, me?.nsfw_allowed === true) ? () => {
    if (!current() || !canOpenGameProfile(game, getCurrentUser()?.nsfw_allowed === true)) return;
    close();
    openGameProfile(game.id, { game });
  } : undefined;
  const image = assets?.large_image ?? assets?.small_image;
  const src = image?.startsWith("mp:external/") ? proxied(discordMediaURL(`https://media.discordapp.net/${image.slice(3)}`)) :
    applicationAssetURL(id, image, 128) ?? (app && playing ? gameImage(app, game) : undefined);
  const [failed, setFailed] = useState<string>();
  const art = src && failed !== src ? <img src={src} alt={assets?.large_text ?? ""} onError={() => setFailed(src)} /> :
    playing ? <UnknownGameIcon size="custom" width={32} height={32} color="currentColor" /> : null;
  const [count, max] = partySize(activity) ?? [];
  const size = count ? max ? t("wmUSiy", { count, max }) : t("UTYMsa", { count }) : undefined;
  const episode = /\w+ (\d+), \w+ (\d+)/.exec(assets?.large_text ?? "");
  const start = timestamps?.start ?? activity.created_at;
  const title = name || app?.name;
  return <div className="vu-details">
    {open && art ? <button type="button" className="vu-cover wc-focus-ring" aria-label={title} onClick={open}>{art}</button> : art}
    <div className="vu-info">
      <Text variant="heading-xs/medium" color="text-strong" dir="auto">{open ?
        <button type="button" className="vu-title wc-focus-ring" onClick={open}>{title}</button> : title}</Text>
      {details && <Text variant="body-xs/normal" color="text-muted" dir="auto">{details}</Text>}
      {!party && state && <Text variant="body-xs/normal" color="text-muted" dir="auto">{state}</Text>}
      <div className="vu-badges body-xs/normal">
        {typeof start === "number" && (playing || timestamps?.end == null) && <ActivityTime start={start} activity={activity} />}
        {party && (size || state) && <span><GroupIcon size="xxs" /><span>{size && state ? `${state} (${size})` : state || size}</span></span>}
        {episode && <span><TopicsIcon size="xxs" />{t("ijVm6y", { seasonNum: episode[1], episodeNum: episode[2] })}</span>}
      </div>
    </div>
  </div>;
}

interface StreamProps {
  target: VoiceInviteTarget;
  stream: VoiceState;
  connected: boolean;
  watching: boolean;
  game?: Activity;
  current(): boolean;
  close(): void;
}

function VoiceStream({ target, stream, connected, watching, game, current, close }: StreamProps) {
  const preview = useStreamPreview(typeof document !== "undefined" && !document.hidden && current() ? target : undefined, stream);
  const [failed, setFailed] = useState<string>();
  const { label, description: action, available, another, watch } = useStreamWatch({ target, stream, connected, watching, current, close });
  return <section className="vu-stream">
    <Text variant="body-xs/medium" color="text-muted" className="vu-streamHeader">{t("HV97U/")}<span className="guilds-live">{t("dI3q4h")}</span></Text>
    <button type="button" className="vu-streamImage wc-focus-ring" aria-label={action} disabled={!available} onClick={event => watch(event.shiftKey)}>
      {preview && failed !== preview ? <img src={proxied(preview)} alt="" draggable={false} onError={() => setFailed(preview)} /> :
        <span className="vu-streamEmpty body-sm/normal"><ScreenArrowIcon size="lg" />{t("uQZTBV")}</span>}
      {available && <span className="vu-watch body-sm/normal">{label}</span>}
    </button>
    {game && <PresenceDetails activity={game} current={current} close={close} />}
    <div className="vu-watchControls">
      <Button size="small" variant="success" fullWidth icon={ScreenArrowIcon} disabled={!available || watching} aria-label={action}
        onClick={event => watch(event.shiftKey)}>{label}</Button>
      {another && available && !watching && connected && <Tooltip text={t("wCrzut")}>
        <Button size="small" variant="secondary" icon={EyePlusIcon} aria-label={t("wCrzut")} onClick={() => watch(true)} />
      </Tooltip>}
    </div>
  </section>;
}

const empty: readonly Activity[] = [];
type PreviewProps = VoiceParticipant & { close(): void; enter(): void; leave(): void };

function useCurrentParticipant(props: VoiceParticipant) {
  const hidden = useStreamerMode(s => s.enabled);
  const auth = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  const [opened] = useState(() => ({ auth, generation }));
  const role = useRolePreview(props.channel.guild_id);
  const current = () => opened.auth === useUserStore.getState().authSession &&
    opened.generation === useLurkingStore.getState().generation && currentVoiceUser(props);
  const allowed = useAccess(() => !hidden && !role && !!auth && auth === opened.auth && generation === opened.generation && currentVoiceUser(props));
  return { allowed, current };
}

function VoicePreviewContent(props: PreviewProps) {
  const { channel, user, state, rooms, close, enter, leave } = props;
  const target = channel.guild_id ? { guildId: channel.guild_id, channelId: channel.id, channelType: channel.type, streamUserId: user.id } : undefined;
  const invite = useVoiceInviteState(target);
  const member = useMember(channel.guild_id, user.id);
  const scoped = usePresenceStore(s => channel.guild_id && user.id !== getCurrentUserId() ?
    s.presences.get(user.id)?.get(channel.guild_id) : undefined);
  const status = usePresenceStore(() => user.id === getCurrentUserId() ? getStatus(user.id) : scoped?.status ?? "offline");
  const device = useOnlineDevice(user.id);
  const { allowed, current } = useCurrentParticipant(props);
  const activities = usePresenceStore(() => allowed ? voicePresence(user.id) : undefined) ?? empty;
  const live = allowed && state.self_stream && invite.stream?.session_id === state.session_id ? invite.stream : undefined;
  const { cards, game, expires } = voiceActivities(activities, !!live, Date.now());
  useDeadline(expires);
  useApplications(s => s.revision);
  useCachedGameVersion();
  const resolved = useResolvedActivities(activities);
  const nonGames = useGuildExperimentBucket(channel.guild_id ?? "", nonGameStreams) === 1;
  const embedded = rooms.filter(r => participantRoom(props, r) && roomLeader(r.instance));
  const roomIdentity = JSON.stringify(embedded.map(({ instance }) => [instance.composite_instance_id, instance.launch_id,
    instance.participants.find(p => p.user_id === user.id)?.session_id]));
  const [openedRooms] = useState(roomIdentity);
  const active = (activity: Activity) => current() && !!voicePresence(user.id)?.includes(activity) && visibleVoiceActivity(activity) &&
    (activity.timestamps?.end == null || activity.timestamps.end > Date.now());
  const streaming = live && (!game || visibleVoiceActivity(game));
  const firstGame = activities.find(streamGame);
  const request = allowed && !live && !firstGame && nonGames && streamRequestAction(channel, user.id);
  const rows = [];
  for (const [key, a] of cards) {
    if (!visibleVoiceActivity(a) || embedded.some(r => r.app.id === a.application_id)) continue;
    const valid = () => active(a);
    const playing = a.type === ActivityType.PLAYING;
    rows.push(spotifyParty(a) ? <SpotifyCard key={key} userId={user.id} activity={a} voice={{ current: valid, close }} /> :
      <section key={key} className="vu-presence" onClickCapture={e => { if (!valid()) { e.stopPropagation(); close(); } }}>
        <Text variant="body-xs/medium" color="text-muted">{t(playing ? "J4MQFX" : a.type === ActivityType.WATCHING ? "xeqvTg" : "ep6av7")}</Text>
        <PresenceDetails activity={a} current={valid} close={close} />
        {firstGame === a && !live && <AskToStreamButton channelId={channel.id} userId={user.id} close={close} />}
        {a.buttons?.length ? <ActivityButtons userId={user.id} activity={a} modal={false} current={valid} onAction={close} /> :
          playing && a.application_id && <ProfileGameActions activity={a} userId={user.id} applicationId={a.application_id} surface="popout" current={valid} onClose={close} />}
        {playing && a.application_id && <ActivityGifts userId={user.id} gameId={a.application_id} />}
      </section>);
  }
  const content = !!(streaming || embedded.length || rows.length || request);
  const revoked = !allowed || openedRooms !== roomIdentity || !content && resolved;
  useLayoutEffect(() => { if (revoked) close(); }, [revoked, close]);
  if (revoked || !content) return null;
  const name = displayName(user, member);
  const decoration = member?.avatar_decoration_data ?? user.avatar_decoration_data;
  const presence = presenceToAvatarStatus(status, isStreaming(scoped?.activities ?? (user.id === getCurrentUserId() ? activities : empty)));
  return <div className="vu-preview" onMouseEnter={enter} onMouseLeave={leave} role="group" aria-label={name}
    onClickCapture={e => { if (!current()) { e.stopPropagation(); close(); } }}>
    <header className="vu-heading">
      <Avatar size={32} src={displayAvatarURL(user, member, channel.guild_id, true, 32)} aria-label={name}
        decoration={avatarDecorationURL(decoration?.asset, 40, true)} device={device} status={presence === "offline" ? undefined : presence} />
      <StyledName name={name} className="vu-name body-sm/medium" styles={member?.display_name_styles ?? user.display_name_styles} />
      <UserServerTag user={user} member={member} />
    </header>
    <Scroller className="vu-scroller">
      {streaming && live && target && <VoiceStream target={target} stream={live} connected={invite.connected} watching={invite.watching}
        game={game} close={close} current={() => current() && (!game || active(game))} />}
      {embedded.map(room => {
        const { app, instance } = room;
        const participant = instance.participants.find(p => p.user_id === user.id);
        const inRoom = () => current() && !!menuActivityInstance(app, channel, instance)?.participants.some(p =>
          p.user_id === user.id && p.session_id === participant?.session_id);
        const watching = activities.some(a => a.type === ActivityType.WATCHING && a.application_id === app.id &&
          (!a.instance_id || a.instance_id === instance.composite_instance_id));
        return <section key={instance.composite_instance_id}>
          <Text variant="body-xs/medium" color="text-muted">{t(watching ? "xeqvTg" : "J4MQFX")}</Text>
          <RoomPreview channel={channel} room={room} current={inRoom} close={close} />
        </section>;
      })}
      {rows}
      {request && <AskToStreamButton channelId={channel.id} userId={user.id} close={close} />}
    </Scroller>
  </div>;
}

function useResolvedActivities(activities: readonly Activity[]) {
  const [resolved, setResolved] = useState<readonly Activity[]>();
  useEffect(() => {
    if (!activities.length) return;
    const pending = [];
    const { cards } = voiceActivities(activities, false, Date.now());
    for (const { application_id: id } of cards.values()) {
      if (snowflake(id) && !getPublicActivity(id)) pending.push(loadApplication(id, true));
    }
    if (!pending.length) { setResolved(activities); return; }
    let mounted = true;
    void Promise.allSettled(pending).then(() => { if (mounted) setResolved(activities); });
    return () => { mounted = false; };
  }, [activities]);
  return !activities.length || resolved === activities;
}

export function VoiceUserPreview({ children, ...props }: VoiceParticipant & { children: ReactElement }) {
  const [opened, show] = useState<VoiceParticipant>();
  const [{ close, enter, leave, setProfile }] = useState(() => voiceHover(show));
  const { user, channel, state } = props;
  const shown = opened?.user.id === user.id && opened.channel.id === channel.id && opened.state.session_id === state.session_id;
  useLayoutEffect(() => close, [close, user.id, channel.id, state.session_id]);
  useEffect(() => {
    if (!shown) return;
    document.addEventListener("visibilitychange", close);
    return () => document.removeEventListener("visibilitychange", close);
  }, [shown, close]);
  const trigger = isValidElement<PopoutProps>(children) && children.type === Popout ? cloneElement(children, {
    onRequestOpen() { setProfile(true); children.props.onRequestOpen?.(); },
    onRequestClose() { setProfile(false); children.props.onRequestClose?.(); },
  }) : children;
  return <Popout position="right" spacing={17} shouldShow={shown} onRequestClose={close}
    renderPopout={() => <VoicePreviewContent {...props} close={close} enter={() => enter(props)} leave={leave} />}>
    <div onMouseEnter={event => { if (!event.buttons) enter(props); }} onMouseLeave={leave}
      onMouseDownCapture={close} onContextMenuCapture={close} onDragStartCapture={close}>{trigger}</div>
  </Popout>;
}
