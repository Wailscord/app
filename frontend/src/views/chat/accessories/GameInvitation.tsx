import { useState, type MouseEvent, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, ConfirmModal, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { canonicalGameId, gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { ChannelType, type Activity, type Channel, type Message } from "@/discord/types";
import { watchHost } from "@/discord/watchInvite";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CloudIcon, EyeIcon, FireIcon, GameControllerIcon, LinkExternalSmallIcon, UserIcon } from "@/icons";
import { AppService, isMock } from "@/platform/native";
import { openAppDirectory } from "@/router";
import { renderEmbeds, useUserSetting } from "@/stores";
import { responseInSession } from "@/stores/actions/messages";
import { launchMainActivity } from "@/stores/actions/mainActivity";
import { useActivityHistory } from "@/stores/activityInventory";
import type { EmbeddedDirectoryApplication } from "@/stores/appDirectoryEmbed";
import { getPublicActivity } from "@/stores/applications";
import { getChannel, isAgeRestrictedChannel, isCurrentChannel, isPrivateChannel, isThread, useChannel } from "@/stores/channel";
import { canReadHistory, useCanReadHistory } from "@/stores/channelAccess";
import { channelActivityTarget, currentChannelActivity, useChannelActivity } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { getMessage, useMessageStore } from "@/stores/message";
import { getActivities, getStatus, usePartyMembers, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useCurrentUser, useUser, useUserStore } from "@/stores/user";
import { applicationAssetURL, applicationIconURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { useGameOffer } from "@/views/activities/CloudPlay";
import { frameSurfaces, joinFrame } from "@/views/activities/frameJoin";
import { useGameJoin } from "@/views/activities/useGameJoin";
import { openGameProfile } from "@/views/gameProfile/open";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { SUPPORTS_REMOTE_JOIN } from "@/views/profile/gameJoin";
import { MessageFlags, showsEmbeds } from "../constants";
import { PlayerAvatar, Runtime } from "./ActivityPlayers";
import { AppEmbed, RestrictedApp, useMessageApplication } from "./AppDirectoryEmbeds";
import { InvitePlatforms } from "./InvitePlatforms";
import { inviteDeadline, invitedRoom, partySize, supersededUntil } from "./gameInvite";
import { ReplyToRequest, RequestDetails } from "./JoinRequest";

interface Props { message: Message; channel: Channel; hideBanner?: boolean }
interface CardProps extends Props { app: EmbeddedDirectoryApplication & ApplicationRecord; account: string }
interface OfferProps extends CardProps { activity?: Activity; footer?: ReactNode; current(): boolean }

function partyActivity(userId: string, appId: string) {
  return getActivities(userId).find((a) => a.application_id === appId);
}

function PartySlot({ userId, guildId, empty }: { userId?: string; guildId?: string; empty: boolean }) {
  const user = useUser(userId);
  const hidden = useRelationshipStore(() => userId && isBlockedOrIgnored(userId));
  if (user && !hidden) return <PlayerAvatar user={user} guildId={guildId ?? null} />;
  return <span aria-hidden className={empty ? "gameInviteSlot empty" : "gameInviteSlot"}><UserIcon size="xxs" /></span>;
}

function GameStatus({ activity, appId, guildId }: { activity: Activity; appId: string; guildId?: string }) {
  const members = usePartyMembers(appId, activity.party?.id);
  const { trending } = useActivityHistory(appId);
  const start = activity.timestamps?.start ?? activity.created_at;
  const [size, max] = partySize(activity) ?? [0, 0];
  const count = Math.max(size, members.length);
  const slots = Math.min(8, Math.max(count, max));
  const Icon = activity.type === 3 ? EyeIcon : GameControllerIcon;
  return <>
    {activity.details && <Text tag="span" variant="body-xs/normal" color="none" lineClamp={1}>{activity.details}</Text>}
    <Text tag="span" variant="body-xs/normal" color="none" className="appEmbedPresence">
      {start != null && Number.isFinite(start) && <span><Icon size="xxs" /><Runtime start={start} /></span>}
      {trending && <span><FireIcon size="xxs" />{t("TsWCdW")}</span>}
    </Text>
    {slots > 0 && <Text tag="span" variant="body-xs/normal" color="none" className="appEmbedCount">
      <span className="gameInviteParty">{Array.from({ length: slots }, (_, i) =>
        <PartySlot key={i} userId={members[i]} guildId={guildId} empty={i >= count} />)}</span>
      {t(max > 0 ? "gLu7NU" : "65JnWC", { partySize: count, maxPartySize: max })}
    </Text>}
  </>;
}

function Card({ message, app, activity, current, account, channel, button, footer, hideBanner }: OfferProps & { button?: ReactNode }) {
  const compact = !activity && !button;
  const request = message.activity?.type === 5 && !compact;
  const gameId = canonicalGameId(app);
  const profile = snowflake(gameId) ? () => openGameProfile(gameId) : app.is_discoverable && app.embedded_surfaces?.includes(0)
    ? () => openAppDirectory(null, app.id) : undefined;
  const view = profile && ((event: MouseEvent) => { event.stopPropagation(); if (current()) profile(); });
  const watch = message.activity?.type === 4;
  const title = watch ? app.name : message.activity?.name_override ?? app.name;
  const icon = watch ? undefined : applicationAssetURL(app.id, message.activity?.icon_override);
  const cover = compact || hideBanner ? undefined : applicationAssetURL(app.id, activity?.assets?.invite_cover_image, 600) ??
    (app.cover_image ? applicationIconURL(app.id, app.cover_image, 600) : undefined);
  return <AppEmbed className="gameInvite" app={app} game={{ compact, icon, cover }} title={title} hideBanner={hideBanner}
    header={watch ? t("BBJXVk", { name: title }) : request ? t("Ckxb6j") : activity || compact ? t("pkq6Vq") : undefined}
    action={view} button={button} footer={footer}>
    {request ? <RequestDetails channel={channel} message={message} account={account} appName={title} expired={!activity} /> :
      activity ? <GameStatus activity={activity} appId={app.id} guildId={channel.guild_id} /> :
      <Text tag="span" className="appEmbedCategory" variant="body-xs/normal" color="none">{t(compact ? "Sq/E1I" : "x1UXGR")}</Text>}
  </AppEmbed>;
}

function GameOffer(props: OfferProps) {
  const { app, activity, account, current } = props;
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const { play, local } = useGameOffer(app.id, "invite", undefined, !activity);
  const [busy, setBusy] = useState(false);
  const launch = !activity && local && session;
  const button = launch || play ? <Button variant="overlay-primary" fullWidth icon={play ? CloudIcon : undefined} disabled={busy}
    onClick={async (event) => {
      event.stopPropagation();
      if (!current() || busy) return;
      if (play) { play.start(); return; }
      if (!launch || !local || useEmbeddedActivitiesStore.getState().sessionId !== session) return;
      setBusy(true);
      try { await AppService.launchGame(account, session, local); }
      catch { if (current()) showToast(t("nS8PUT"), { kind: "error" }); }
      finally { setBusy(false); }
    }}>{t(play ? "jaYS/h" : "s+J8Dl")}</Button> : undefined;
  return <Card {...props} button={button} />;
}

function ConnectOffer(props: OfferProps & { joined: boolean }) {
  const commands = useGameApplicationCommands(props.app.id);
  const [busy, setBusy] = useState(false);
  if (commands.hasAlreadyLinked || !commands.canStartAuthorization) return <Fallback {...props} />;
  return <Card {...props} button={<Button variant="overlay-primary" fullWidth disabled={busy} onClick={async (event) => {
    event.stopPropagation();
    if (!props.current() || busy) return;
    setBusy(true);
    try { await commands.startAuthorization(); }
    catch (error) {
      if (props.current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" });
    } finally { setBusy(false); }
  }}>{t("lw71Nf")}</Button>} />;
}

function Fallback(props: OfferProps & { joined: boolean }) {
  const { message, activity, account, app } = props;
  if (message.activity?.type === 5 && message.author.id !== account && activity && ((activity.flags ?? 0) & 2)) {
    const size = partySize(activity);
    if (size && (!size[1] || size[0] < size[1])) return <Card {...props} button={<ReplyToRequest key={message.id} {...props}
      activity={activity} applicationId={app.id} appName={app.name} />} />;
  }
  if (!props.joined) return <GameOffer {...props} />;
  return <Card {...props} button={<Button variant="overlay-primary" fullWidth disabled>{t("KC26NR")}</Button>} />;
}

function FrameJoinButton({ app, message, channel, activity, current }: OfferProps & { activity: Activity }) {
  const [busy, setBusy] = useState(false);
  return <Button variant="overlay-primary" fullWidth submitting={busy} onClick={async (event) => {
    event.stopPropagation();
    if (busy || !current()) return;
    setBusy(true);
    const invite = { channelId: channel.id, messageId: message.id };
    try { await joinFrame({ app, userId: message.author.id, activity, party: true, invite, current }); }
    finally { setBusy(false); }
  }}>{t("VJlc0S")}</Button>;
}

function useRemoteJoin({ message, channel, app, activity, account, current }: OfferProps & { activity: Activity }) {
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const own = usePresenceStore(() => partyActivity(account, app.id));
  const [busy, setBusy] = useState(false);
  const supported = SUPPORTS_REMOTE_JOIN & (activity.flags ?? 0) & (own?.flags ?? 0);
  if (!supported || typeof own?.platform !== "string" || own.platform === "desktop" || !session || typeof activity.session_id !== "string" || !activity.session_id) return;
  const target = { userId: message.author.id, applicationId: app.id, partyId: activity.party?.id ?? "", activitySessionId: activity.session_id, remote: true };
  const join = async (event: MouseEvent) => {
    event.stopPropagation();
    if (busy || !current()) return;
    setBusy(true);
    try { await responseInSession(AppService.joinGameElsewhere(account, session, { target, channelId: channel.id, messageId: message.id })); }
    catch { if (current()) showToast("Could not join this party.", { kind: "error" }); }
    finally { setBusy(false); }
  };
  return { platform: own.platform, button: <Button variant="overlay-primary" fullWidth submitting={busy} onClick={join}>{t("VJlc0S")}</Button> };
}

function LiveInvite(props: OfferProps & { activity: Activity }) {
  const { message, channel, app, activity, current, account } = props;
  const remote = useRemoteJoin(props);
  const { local } = useGameOffer(app.id, "invite", undefined, true);
  const own = usePresenceStore(() => partyActivity(account, app.id));
  const roomId = isThread(channel) ? channel.parent_id : channel.id;
  const room = useChannelActivity(message.activity?.type === 1 && ((activity.flags ?? 0) & 256) ? app : undefined, roomId);
  const matches = invitedRoom(message, activity, room.instance);
  const joined = activity.party?.id != null && activity.party.id === own?.party?.id || matches && room.joined;
  const size = partySize(activity);
  const hasRoom = message.activity?.type === 1 && message.author.id !== account && !joined && size && (!size[1] || size[0] < size[1]);
  const join = useGameJoin(hasRoom && !app.embedded_surfaces?.length ? activity : undefined, message.author.id, current, undefined, message);
  const footer = joined ? undefined : <InvitePlatforms activity={activity} remote={hasRoom && remote ? remote.platform : undefined} launchable={!!local} />;
  if (hasRoom && remote) return <Card {...props} footer={footer} button={remote.button} />;
  if (join) return <Card {...props} footer={footer} button={<Button variant="overlay-primary" fullWidth onClick={(event) => {
    event.stopPropagation();
    join();
  }}>{t("VJlc0S")}</Button>} />;
  if (hasRoom && matches && room.target?.instanceId && roomId) {
    return <Card {...props} footer={footer} button={<Button variant="overlay-primary" fullWidth onClick={(event) => {
      event.stopPropagation();
      if (!current()) return;
      const target = channelActivityTarget(app, roomId), destination = getChannel(roomId);
      if (!target?.instanceId || target.instanceId !== room.target?.instanceId || !destination) return;
      const latest = currentChannelActivity(app, destination);
      if (!latest.joined && invitedRoom(message, activity, latest.instance)) launchMainActivity(app.id, {}, target);
    }}>{t("VJlc0S")}</Button>} />;
  }
  const surfaces = hasRoom && ((activity.flags ?? 0) & 256) ? frameSurfaces(app) : undefined;
  if (surfaces?.main || surfaces?.room || surfaces?.voice) return <Card {...props} footer={footer} button={<FrameJoinButton {...props} />} />;
  if ((activity.flags ?? 0) & 1024) return <ConnectOffer {...props} footer={footer} joined={joined} />;
  return <Fallback {...props} footer={footer} joined={joined} />;
}

function watchSource(row: Message, channel: Channel) {
  return !row.webhook_id && !row.author.bot && !row.author.system && snowflake(row.author.id) && !row.activity_instance &&
    !row.message_snapshots?.length && showsEmbeds(row.flags) &&
    !((row.flags ?? 0) & (MessageFlags.EPHEMERAL | MessageFlags.LOADING | MessageFlags.HIDDEN_SUSPENDED_USER)) &&
    snowflake(channel.id) && (channel.guild_id == null || snowflake(channel.guild_id)) &&
    (row.guild_id == null || row.guild_id === channel.guild_id) && (row.application_id == null || row.application_id === row.application?.id);
}

function WatchOffer(props: OfferProps & { activity: Activity }) {
  const { channel, message, activity, account, app, current } = props;
  const [review, setReview] = useState<{ current(): boolean }>();
  const hidden = useStreamerMode(hidePersonalInformation);
  const participating = () => message.author.id === account || !!activity.party?.id && getActivities(account).some(a =>
    a.application_id === app.id && a.party?.id === activity.party?.id && a.type === 3);
  const joined = usePresenceStore(participating);
  function available() {
    const row = getMessage(channel.id, message.id);
    return !!row && watchSource(row, channel) && row.channel_id === channel.id && current() && renderEmbeds() &&
      !participating() && !hidePersonalInformation(useStreamerMode.getState());
  }
  const destination = `https://discord.com/channels/${channel.guild_id ?? "@me"}/${channel.id}/${message.id}`;
  const button = !hidden && !joined && <Button variant="overlay-primary" fullWidth icon={LinkExternalSmallIcon} onClick={event => {
    event.stopPropagation();
    if (event.isTrusted && available()) setReview({ current: available });
  }}>{t("flvacA")}</Button>;
  return <>
    <Card {...props} button={button} />
    {review && !hidden && !joined && review.current() && <ConfirmModal title={t("eyKDl5")} onClose={() => setReview(undefined)}
      confirmText={t("flvacA")} onConfirm={async () => {
        if (isMock || document.hidden || !review.current()) return;
        try { await Browser.OpenURL(destination); }
        catch { if (review.current()) showToast(t("RW4lJz"), { kind: "error" }); }
      }}>
      {t("BBJXVk", { name: app.name })}<br />
      <Text tag="span" variant="body-sm/normal" color="text-subtle" dir="ltr">{destination}</Text>
    </ConfirmModal>}
  </>;
}

function Invitation(props: CardProps) {
  const { message, channel, app } = props;
  const owner = useUserStore((s) => s.authSession);
  const hostId = message.activity?.type !== 5 ? message.author.id : message.author.id === props.account && channel.type === ChannelType.DM
    ? channel.recipient_ids?.[0] : props.account;
  const watch = message.activity?.type === 4;
  function findHost() {
    if (!hostId) return;
    if (!watch) return partyActivity(hostId, app.id);
    if (!["online", "idle", "dnd"].includes(getStatus(hostId))) return;
    return getActivities(hostId).find(a => a.application_id === app.id && watchHost(a) &&
      (message.activity?.party_id == null || a.party?.id === message.activity.party_id));
  }
  const presence = usePresenceStore(findHost);
  const deadline = inviteDeadline(message, presence);
  const now = Date.now();
  const activity = deadline > now ? presence : undefined;
  const later = useMessageStore((s) => activity || watch ? 0 : supersededUntil(message, presence, s.channels.get(channel.id)?.messages));
  useDeadline(activity ? deadline : later > now ? later : Infinity);
  function current() {
    const row = getMessage(channel.id, message.id);
    return !!owner && owner === useUserStore.getState().authSession && getPublicActivity(app.id) === app &&
      isCurrentChannel(channel) && canReadHistory(channel) && !isBlockedOrIgnored(message.author.id) &&
      row?.author.id === message.author.id && row.application?.id === app.id && row.activity?.type === message.activity?.type &&
      row.activity?.party_id === message.activity?.party_id && !!hostId && findHost() === presence &&
      (deadline > Date.now()) === !!activity;
  }
  if (watch) return activity ? <WatchOffer {...props} activity={activity} current={current} /> : <Card {...props} current={current} />;
  if (activity) return <LiveInvite {...props} activity={activity} current={current} />;
  if (later > now) return <Card {...props} current={current} />;
  return <GameOffer {...props} current={current} />;
}

function PublicInvite({ id, ...props }: Props & { id: string }) {
  const { channel } = props;
  const app = useMessageApplication(id, true);
  const user = useCurrentUser();
  if (!app || !user) return null;
  if ((user.nsfw_allowed !== true || !isPrivateChannel(channel) && !isAgeRestrictedChannel(channel)) && gameIsRestricted(app, false)) {
    return <RestrictedApp invitation adult={user.nsfw_allowed === true} />;
  }
  return <Invitation {...props} app={app} account={user.id} />;
}

export function GameInvitation({ message, channel, hideBanner }: Props) {
  const visible = useUserSetting(renderEmbeds);
  const current = useChannel(channel.id);
  const readable = useCanReadHistory(current);
  const hidden = useRelationshipStore(() => isBlockedOrIgnored(message.author.id));
  const id = message.application?.id;
  if (!visible || !readable || !current || hidden || !snowflake(id) || !snowflake(message.id) || message.channel_id !== current.id ||
    message.application_id != null && message.application_id !== id || message.guild_id != null && message.guild_id !== current.guild_id) return null;
  if (message.activity?.type === 4 && !watchSource(message, current)) return null;
  return <PublicInvite id={id} message={message} channel={current} hideBanner={hideBanner} />;
}
