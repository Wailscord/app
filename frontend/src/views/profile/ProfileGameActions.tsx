import { Button, ConfirmModal, Tooltip, type MenuEntry } from "@/components/common";
import { ChannelType, type Activity, type Channel, type User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { GameControllerIcon } from "@/icons";
import { t } from "@/i18n";
import { AppService } from "@/platform/native";
import type { GameJoinTarget } from "@/platform/types";
import { channelPath, navigate } from "@/router";
import { responseInSession } from "@/stores/actions/messages";
import { getPublicActivity } from "@/stores/applications";
import { getChannel, getDMChannelId, useChannelStore } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { privateChannelAllowed } from "@/stores/channelActivity";
import { emit } from "@/stores/dispatcher";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { useLurkingStore } from "@/stores/lurking";
import { hydrateChannel } from "@/stores/normalize";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { isFriend, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUser, getUser, useCurrentUser, useUser, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { userTag } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { CloudPlayButton, useGameOffer, useLocalGameTarget } from "@/views/activities/CloudPlay";
import { useGameJoin } from "@/views/activities/useGameJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { FrameActivityAction } from "./FrameActivityAction";
import { desktopJoinable, desktopParty, EMBEDDED, profileGameAction, SUPPORTS_JOIN_URL } from "./gameJoin";
import { sharedVoice, visiblePeer } from "./partyAccess";

interface Props {
  userId: string;
  applicationId: string;
  activity: Activity;
  surface: "modal" | "popout";
  onClose?: () => void;
  current?: () => boolean;
}

function peerDM(channel: Channel, userId: string, account: string) {
  const peers = channel.recipients;
  return channel.type === ChannelType.DM && snowflake(channel.id) && channel.recipient_ids?.[0] === userId &&
    (peers == null || peers.length === 1 && peers[0]?.id === userId && !peers[0].bot && !peers[0].system) &&
    privateChannelAllowed(channel, account);
}

function usePartyAction(props: Omit<Props, "surface"> | undefined) {
  const me = useCurrentUser(), host = useUser(props?.userId);
  const owner = useUserStore((s) => s.authSession);
  const session = useEmbeddedActivitiesStore((s) => s.sessionId);
  const epoch = useEmbeddedActivitiesStore((s) => s.epoch);
  const app = props && getPublicActivity(props.applicationId);
  const current = () => {
    const live = useEmbeddedActivitiesStore.getState();
    return !!owner && !!session && !!me && owner === useUserStore.getState().authSession && live.accountId === me.id &&
      live.sessionId === session && live.epoch === epoch && props?.current?.() !== false;
  };
  const action = () => {
    if (!props || !app || !host || !current() || getPublicActivity(props.applicationId) !== app) return;
    const { userId, activity } = props;
    const viewer = getCurrentUser(), peer = getUser(userId);
    if (!viewer || viewer.id !== me?.id || !peer || peer.username !== host.username || !visiblePeer(userId) ||
      !getActivities(userId).includes(activity)) return;
    return profileGameAction(activity, app, viewer, peer, { own: getActivities(viewer.id), friend: isFriend(userId), sharedVoice: sharedVoice(userId) });
  };
  useRelationshipStore(action);
  usePresenceStore(action);
  useVoiceStateStore(action);
  useLiveVoice(action);
  const kind = useAccess(action);
  const join = useGameJoin(kind === "join" ? props?.activity : undefined, props?.userId ?? "", () => action() === "join", props?.onClose);
  if (!kind || !props || !me || !host || typeof props.activity.session_id !== "string") return;

  const { activity, userId, applicationId, onClose } = props;
  const account = me.id;
  const viaURL = !!((activity.flags ?? 0) & SUPPORTS_JOIN_URL);
  const label = t(kind === "joined" ? "DPfdsq" : kind === "join" ? "VJlc0S" : "OKsSCR");
  const activitySessionId = props.activity.session_id;
  const ask = (local: string | null | undefined) => {
    if (action() !== "ask") return;
    const target: GameJoinTarget = { userId, applicationId, activitySessionId, partyId: activity.party?.id ?? "" };
    let submitted = false, dismissed = false;
    const request = async () => {
      if (submitted || dismissed || action() !== "ask") return;
      submitted = true;
      try {
        if (!viaURL) {
          if (!local || await AppService.launchableGame(account, session, [local]) !== local) throw new Error("Game changed");
          if (dismissed || action() !== "ask") return;
        }
        const { body: dm } = await responseInSession(AppService.askToJoinGame(account, session, target));
        if (dismissed || action() !== "ask") return;
        const existing = getDMChannelId(userId);
        if (!peerDM(hydrateChannel(dm, useUserStore.getState().users), userId, account) || existing && existing !== dm.id) throw new Error("Wrong DM");
        if (!getChannel(dm.id)) emit("CHANNEL_CREATE", dm);
        const channel = getChannel(dm.id);
        if (!channel || !peerDM(channel, userId, account) || getDMChannelId(userId) !== dm.id) return;
        onClose?.();
        navigate(channelPath(null, dm.id));
      } catch (error) {
        if (!dismissed && current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("I9hCsP"), { kind: "error" });
      }
    };
    openModal((close) => <ConfirmModal title={t("wFAvxM", { name: activity.name })} confirmText={label}
      onClose={() => { dismissed = true; close(); }} onConfirm={request}>
      This sends a direct message to <strong><bdi>@{userTag(host)}</bdi></strong> asking to join their game.
    </ConfirmModal>);
  };
  const control = (local: string | null | undefined) => {
    const reason = kind === "joined" ? t("TYSymS") : !viaURL && !local ? t("SqJBnN", { name: activity.name })
      : kind === "join" && !join ? t("cTdr3x") : undefined;
    return { reason, activate: reason ? undefined : kind === "join" ? join : () => ask(local) };
  };
  return { label, needsLocal: kind !== "joined" && !viaURL, control };
}

export function useProfileJoinAction(props: Props & { local: string | null | undefined }) {
  const party = usePartyAction(props);
  const { surface, local } = props;
  if (!party || party.needsLocal && local === undefined) return null;
  const { reason, activate } = party.control(local);
  const button = <Button icon={GameControllerIcon} variant={surface === "modal" ? "secondary" : "brand"} size="small"
    fullWidth={surface === "popout"} disabled={!!reason} onClick={(event) => {
      event.stopPropagation();
      activate?.();
    }}>{party.label}</Button>;
  return reason ? <Tooltip text={reason}><span>{button}</span></Tooltip> : button;
}

function memberGame(user: User) {
  const { id } = user;
  const { accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  const peer = getUser(id);
  if (!useUserStore.getState().authSession || !accountId || getCurrentUser()?.id !== accountId || !sessionId ||
    useLurkingStore.getState().sessionId !== sessionId || !snowflake(id) || id === accountId || user.bot || user.system ||
    !peer?.username || peer.bot || peer.system || peer.username !== user.username ||
    hidePersonalInformation(useStreamerMode.getState()) || !visiblePeer(id)) return;
  return getActivities(id).find(desktopParty);
}

export function useMemberGameActions(user: User, enabled: boolean): MenuEntry[] {
  const select = () => enabled ? memberGame(user) : undefined;
  useUserStore(select);
  useEmbeddedActivitiesStore(select);
  useLurkingStore(select);
  useRelationshipStore(select);
  useStreamerMode(select);
  const activity = usePresenceStore(select);
  const allowed = () => {
    const account = useEmbeddedActivitiesStore.getState().accountId;
    if (!activity || !account) return false;
    const dm = getChannel(getDMChannelId(user.id));
    return !dm || peerDM(dm, user.id, account);
  };
  const visible = useChannelStore(allowed);
  const app = usePublicActivity(visible ? activity?.application_id : undefined);
  const party = usePartyAction(activity && app ? { userId: user.id, applicationId: app.id, activity,
    current: () => select() === activity && allowed() } : undefined);
  const local = useLocalGameTarget(party?.needsLocal ? app?.id : undefined, app);
  if (!party || !activity) return [];
  const { reason, activate } = party.control(local);
  return [{ type: "item", id: `join-${activity.application_id}`, label: party.label, subtext: activity.name, disabled: !!reason, action: activate }];
}

function JoinAction(props: Props & { local: string | null | undefined }) {
  return useProfileJoinAction(props);
}

export function ProfileGameActions(props: Props) {
  const { activity, applicationId, surface, onClose } = props;
  const join = !activity.buttons?.length && desktopJoinable(activity);
  const viaURL = !!((activity.flags ?? 0) & SUPPORTS_JOIN_URL);
  const { play, local } = useGameOffer(applicationId, surface, onClose, join && !viaURL);
  const cloud = surface === "modal" || !viaURL;
  if (!activity.buttons?.length && (activity.flags ?? 0) & EMBEDDED) {
    return surface === "popout" && play ? <CloudPlayButton play={play} surface={surface} /> : <FrameActivityAction {...props} />;
  }
  return <>
    {join && !(surface === "popout" && cloud && play) && <JoinAction {...props} local={local} />}
    {cloud && <CloudPlayButton play={play} surface={surface} />}
  </>;
}
