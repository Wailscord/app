import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Avatar, Button, Tooltip, cx, openContextMenu, statusLabel, type MenuEntry } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { ChannelType, RelationshipType, type Activity } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, CheckmarkSmallBoldIcon, ChevronSmallRightIcon, GameControllerIcon, GroupArrowRightIcon, GroupPlusIcon, HandRequestSpeakIcon, PhoneIcon, SendMessageIcon, StageIcon, StarIcon, StarOutlineIcon, UserClockIcon, UserPlusIcon, VoiceNormalIcon, XSmallIcon } from "@/icons";
import { channelPath, getRoute, navigate } from "@/router";
import { acceptFriendRequest, addFriend, openPrivateChannel, removeRelationship } from "@/stores/actions";
import { useDataConsents } from "@/stores/actions/consent";
import { isApplicationRestricted } from "@/stores/applications";
import { getChannel, getDMChannelId, useChannelStore } from "@/stores/channel";
import { privateChannelAllowed } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { friendInviteDM } from "@/stores/friendInvites";
import { getGuild } from "@/stores/guild";
import { useFriendGameEntry } from "@/stores/friendGames";
import { sendActivityMessage, sendMessage } from "@/stores/actions/messages";
import { useLibraryStore } from "@/stores/library";
import { useLurkingStore } from "@/stores/lurking";
import { getActivities, getOnlineDevice } from "@/stores/presence";
import { hasUnread, useReadStateStore } from "@/stores/readState";
import { getRelationship, isBlockedOrIgnored, isFriend, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { getDiscoverableVoiceState } from "@/stores/voiceState";
import { applicationIconURL, avatarDecorationURL, guildIconURL, userAvatarURL } from "@/utils/cdn";
import { createNonce, snowflake } from "@/utils/snowflake";
import { appendGameInvites } from "@/views/activities/inviteToGame";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { UserServerTag } from "@/views/guilds/ServerTag";
import { ActivityStatus } from "@/views/members/ActivityStatus";
import { ActivityType, displayActivities, isStreaming } from "@/views/members/activity";
import { UserContextMenu } from "@/views/profile";
import { StyledName } from "@/views/profile/StyledName";
import { useMemberGameActions } from "@/views/profile/ProfileGameActions";
import { desktopJoinable, desktopParty } from "@/views/profile/gameJoin";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { containsInvite, hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { isGame, type Person } from "./widgetPeopleModel";

const location = "friends-popout";
interface Target {
  person: Person;
  account: string;
  current: () => boolean;
}
interface GameTarget extends Target { close: () => void }

function available({ person, current }: Target) {
  const { user, relationship } = person;
  const live = getRelationship(user.id);
  if (person.suggestion) {
    const consent = useDataConsents.getState();
    if (!consent.values?.personalization || consent.saving || hidePersonalInformation(useStreamerMode.getState()) || user.bot || user.system) return false;
  }
  const same = live === relationship || (person.suggestion && !live && relationship.type === RelationshipType.NONE);
  return current() && snowflake(user.id) && !!same && !isBlockedOrIgnored(user.id) &&
    !relationship.user_ignored && !relationship.is_spam_request && (getUser(user.id) ?? relationship.user) === user;
}

function conversation(account: string, id: string) {
  const dm = getChannel(getDMChannelId(id));
  if (!dm) return;
  if (isFriend(id)) return friendInviteDM(id, dm.id) ?? null;
  if (dm.type !== ChannelType.DM || dm.recipient_ids?.[0] !== id || !privateChannelAllowed(dm, account) ||
    dm.recipients && (dm.recipients.length !== 1 || dm.recipients[0].id !== id)) return null;
  return dm.id;
}

function UserMenu({ target, close }: { target: Target; close: () => void }) {
  const valid = () => available(target) && conversation(target.account, target.person.user.id) !== null;
  useRelationshipStore(valid);
  useDataConsents(valid);
  useUserStore(valid);
  useLurkingStore(valid);
  useStreamerMode(valid);
  const live = useChannelStore(valid);
  useLayoutEffect(() => { if (!live) close(); }, [live, close]);
  return live ? <UserContextMenu user={target.person.user} onClose={close} /> : null;
}

function failure(error: unknown, current: () => boolean) {
  if (current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("n6Jo3E"), { kind: "error" });
}

function RequestButtons({ target }: { target: Target }) {
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef(false);
  const { relationship, user } = target.person;
  useLayoutEffect(() => {
    pending.current = false;
    setBusy(false);
    return () => { pending.current = false; clearTimeout(timer.current); };
  }, [relationship, user]);
  const incoming = relationship.type === RelationshipType.INCOMING_REQUEST;
  async function act(accept: boolean) {
    if (pending.current || !available(target)) return;
    pending.current = true;
    setBusy(true);
    const begin = Date.now();
    try {
      if (target.person.suggestion) await addFriend(user.id, location, () => {
        if (!available(target)) throw new DOMException("Suggestion changed", "AbortError");
      });
      else if (accept) await acceptFriendRequest(relationship, location);
      else await removeRelationship(relationship.id, location, () => {
        if (!available(target)) throw new DOMException("Request changed", "AbortError");
      });
    } catch (error) {
      failure(error, target.current);
    } finally {
      if (pending.current && available(target)) timer.current = window.setTimeout(() => {
        pending.current = false;
        setBusy(false);
      }, Math.max(0, 2000 - (Date.now() - begin)));
    }
  }
  if (target.person.suggestion) return <Tooltip text={t("w5uwoI")}><Button variant="secondary" size="small" icon={UserPlusIcon}
    aria-label={t("w5uwoI")} disabled={busy} onClick={() => void act(true)} /></Tooltip>;
  const cancel = t(incoming ? "ytCpKs" : "bTfA//");
  return <>
    {incoming && <Tooltip text={t("MMlhsr")}><Button variant="secondary" size="small" icon={CheckmarkLargeIcon}
      aria-label={t("MMlhsr")} disabled={busy} onClick={() => void act(true)} /></Tooltip>}
    <Tooltip text={cancel}><Button variant="secondary" size="small" icon={incoming ? XSmallIcon : UserClockIcon}
      aria-label={cancel} disabled={busy} onClick={() => void act(false)} /></Tooltip>
  </>;
}

function MessageInvite({ target }: { target: GameTarget }) {
  const { person: { user, activities }, account, current } = target;
  const entry = useFriendGameEntry(user.id, activities.find(isGame));
  const own = getActivities(account).find(isGame)?.name;
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(timer);
  }, [sent]);
  if (!entry && !own) return null;
  const allowed = () => available(target) && !hidePersonalInformation(useStreamerMode.getState()) && conversation(account, user.id) !== null;
  async function send() {
    if (!allowed()) return;
    setSent(true);
    try {
      const id = await openPrivateChannel(user.id, false);
      const valid = () => allowed() && conversation(account, user.id) === id;
      if (!valid()) return;
      target.close();
      navigate(channelPath(null, id));
      const { sessionId } = useLurkingStore.getState();
      if (entry && sessionId) await sendActivityMessage(id, t("DwAcMz"), createNonce(), { entry, sessionId, current: valid });
      else if (own) await sendMessage(id, t("UVBA9g", { gameName: own }), { location: "overlay" });
    } catch (error) { failure(error, current); }
  }
  const label = t("XHxDIV");
  return <Tooltip text={label}><Button variant="icon-only" size="small" icon={sent ? CheckmarkSmallBoldIcon : SendMessageIcon} disabled={sent}
    aria-label={label} onClick={() => void send()} /></Tooltip>;
}

function GameControl({ target }: { target: GameTarget }) {
  const { person: { user, activities }, account } = target;
  const peer = activities.find(desktopParty);
  const own = getActivities(account).find(desktopJoinable);
  const censor = useStreamerMode(hideInstantInvites);
  const privateName = censor && [user.global_name, user.username, peer?.name, own?.name].some(text => !!text && containsInvite(text));
  const eligible = !privateName && !user.bot && !user.system && conversation(account, user.id) !== null;
  const actions = useMemberGameActions(user, eligible && !!peer && getActivities(user.id).find(desktopParty) === peer);
  const join = actions.find(item => item.type === "item" && item.id === `join-${peer?.application_id}`);
  useLibraryStore(state => !!own && state.v);
  useEmbeddedActivitiesStore(state => !!own && state.v);
  const invites: MenuEntry[] = [];
  const ask = join?.type === "item" && join.label === t("OKsSCR");
  if (eligible && own && (!join || ask)) appendGameInvites(invites, { user });
  const invite = invites.find(item => item.type === "item" && item.id === `invite-to-join-${own?.application_id}`);
  const choice = invite ?? join;
  if (!choice && eligible && isFriend(user.id)) return <MessageInvite target={target} />;
  if (choice?.type !== "item" || typeof choice.label !== "string" || choice.label === t("DPfdsq")) return null;
  const Icon = invite ? GroupPlusIcon : ask ? HandRequestSpeakIcon : GroupArrowRightIcon;
  return <Tooltip text={choice.label}><Button variant="icon-only" size="small" icon={Icon} disabled={choice.disabled}
    aria-label={choice.label} onClick={() => {
      if (available(target) && !hidePersonalInformation(useStreamerMode.getState()) && conversation(account, user.id) !== null) choice.action?.();
    }} /></Tooltip>;
}

function GameIcon({ activity, size }: { activity: Activity; size: number }) {
  const app = usePublicActivity(activity.application_id);
  const [failed, setFailed] = useState<string>();
  const icon = app?.icon && !isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed) && applicationIconURL(app.id, app.icon, size);
  return <div className="wpeople-game" aria-hidden>{icon && failed !== icon
    ? <img src={icon} width={size} height={size} alt="" onError={() => setFailed(icon)} />
    : <GameControllerIcon size="custom" width={size} height={size} color="currentColor" />}</div>;
}

function Details({ person, censor }: { person: Person; censor: boolean }) {
  const { voice, user } = person;
  const activities = censor ? person.activities.map(activity => ({ ...activity, name: redactInvites(activity.name),
    state: activity.state && redactInvites(activity.state), details: activity.details && redactInvites(activity.details),
    emoji: activity.emoji?.name ? { ...activity.emoji, name: redactInvites(activity.emoji.name) } : activity.emoji })) : person.activities;
  const streaming = !!voice && !!getDiscoverableVoiceState(user.id)?.self_stream;
  if (!voice || activities.some(activity => activity.type === ActivityType.PLAYING)) {
    const channel = censor && voice?.name ? { ...voice, name: redactInvites(voice.name) } : voice;
    return <ActivityStatus activities={activities} userId={user.id} voice={channel && { channel, streaming, grouped: false }} />;
  }
  const guild = getGuild(voice.guild_id);
  const first = displayActivities(activities)[0];
  const icon = !first && guild && guildIconURL(guild, 16);
  const VoiceIcon = !guild ? PhoneIcon : voice.type === ChannelType.GUILD_STAGE_VOICE ? StageIcon : VoiceNormalIcon;
  const name = guild ? voice.name ?? "" : t("9FaEzi");
  return <div className="wpeople-voice body-xs/medium">
    {!first && guild && <>{icon && <img src={icon} width={14} height={14} alt="" />}
      <span className="wpeople-guild">{censor ? redactInvites(guild.name) : guild.name}</span>
      <ChevronSmallRightIcon size="xxs" color="currentColor" /></>}
    <VoiceIcon size="xxs" color="var(--text-status-online)" />
    <span className="wpeople-room">{censor ? redactInvites(name) : name}</span>
    {first && <ActivityStatus userId={user.id} activities={[first]} />}
  </div>;
}

interface RowProps extends Target {
  close: () => void;
  toggle: (id: string) => void;
  recent?: boolean;
}

export function WidgetPeopleRow(props: RowProps) {
  const { person, account, current, close, toggle, recent } = props;
  const { user, name, relationship, member, favorite, offline, activities } = person;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const opening = useRef(false);
  const reduced = useReducedMotion();
  const hide = useStreamerMode(hidePersonalInformation);
  const censor = useStreamerMode(hideInstantInvites);
  const friend = relationship.type === RelationshipType.FRIEND;
  const dm = useChannelStore(() => conversation(account, user.id));
  const unread = useReadStateStore(() => !!dm && hasUnread(dm));
  const status = presenceToAvatarStatus(person.status, isStreaming(activities));
  const description = useId();
  const details = !offline && (person.voice || activities.length > 0);
  const game = activities.find(isGame);
  const sameGame = !!game && getActivities(account).some((own) => isGame(own) && own.application_id === game.application_id);
  const Star = favorite ? StarIcon : StarOutlineIcon;
  const label = t(favorite ? "Xr8XHk" : "w1MU8Y");
  async function open() {
    if (opening.current || !available(props) || user.system || user.bot || conversation(account, user.id) === null) return;
    const route = getRoute();
    opening.current = true;
    try {
      const id = await openPrivateChannel(user.id, false);
      if (available(props) && getRoute() === route && conversation(account, user.id) === id) {
        close();
        navigate(channelPath(null, id));
      }
    } catch (error) {
      failure(error, current);
    } finally {
      opening.current = false;
    }
  }
  return <div className={cx("wpeople-row", offline && "wpeople-offline")} data-user-id={user.id} data-unread={unread || undefined}
    onContextMenu={event => {
      if (!hide && available(props) && dm !== null) openContextMenu(event, dismiss => <UserMenu target={props} close={dismiss} />);
    }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <div className={cx("wpeople-inner", recent && "wpeople-recent")}>
      <button type="button" className="wpeople-open wc-focus-ring" data-people-focus aria-disabled={dm === null || user.bot || user.system || undefined}
        aria-label={t("Qb5Km1", { name })} aria-describedby={details ? description : undefined} onClick={() => void open()} />
      <Tooltip text={statusLabel(status)} labelChild={false}><div className="wpeople-avatar" onClick={() => void open()}>
        <Avatar src={userAvatarURL(user, hovered && !reduced, 64)} size={32} decoration={avatarDecorationURL(user.avatar_decoration_data?.asset, 38, hovered && !reduced)}
          status={status} device={getOnlineDevice(user.id)} aria-label={name} />
      </div></Tooltip>
      <div className="wpeople-text">
        <div className="wpeople-name body-md/medium">
          <StyledName className="wpeople-label" name={name} styles={member?.display_name_styles ?? user.display_name_styles} effects={friend} />
          {friend && !hide && <UserServerTag user={user} />}
        </div>
        {details && <div id={description} className="wpeople-details" onClick={() => void open()}><Details person={person} censor={censor} /></div>}
      </div>
      <div className="wpeople-actions">
        {friend && (hovered || focused) && <>
          <Tooltip text={label}><button type="button" className="wpeople-star wc-focus-ring" aria-pressed={favorite} aria-label={label}
            onClick={() => { if (available(props)) toggle(user.id); }}><Star size="sm" color="currentColor" /></button></Tooltip>
          </>}
        {friend && !hide && (hovered || focused || sameGame) && (activities.some(desktopParty) || activities.some(isGame) || getActivities(account).some(isGame) || getActivities(account).some(desktopJoinable)) && <GameControl target={props} />}
        {game && (friend || activities.some(a => a.type === ActivityType.PLAYING)) && <GameIcon activity={game} size={friend ? 24 : 20} />}
        {!friend && <RequestButtons target={props} />}
      </div>
    </div>
  </div>;
}
