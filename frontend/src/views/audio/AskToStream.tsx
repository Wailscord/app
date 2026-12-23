import { create } from "zustand";
import { Button, Tooltip, type MenuEntry } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { streamDeadline, streamGame } from "@/discord/streamRequest";
import { ChannelType, type Channel, type Message, type VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ScreenStreamIcon } from "@/icons";
import { AppService } from "@/platform/native";
import type { StreamRequest } from "@/platform/types";
import { responseInSession } from "@/stores/actions/messages";
import { getLocalVoiceState, getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getPublicActivity, isApplicationRestricted } from "@/stores/applications";
import { getChannel, isPrivateChannel, useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import { getGuildExperimentBucket, useGuildExperimentBucket } from "@/stores/experiments";
import { getGuild } from "@/stores/guild";
import { canSendMessages } from "@/stores/guildVerification";
import { getMember } from "@/stores/member";
import { getMessage } from "@/stores/message";
import { computePermissions } from "@/stores/permission";
import { getActivities, getStatus, usePresenceStore } from "@/stores/presence";
import { getRelationship, isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getRolePreview } from "@/stores/rolePreview";
import { getCurrentUser, getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { canJoinCall } from "./calls";
import { streamConnection, useLiveVoice } from "./liveVoice";
import { watchStream } from "./watchStream";

export const nonGameStreams = murmurhash3("2026-10-request-to-stream-non-games");
const cooldowns = new Map<string, number>();
const useCooldown = create(() => ({ revision: 0 }));
const changed = () => useCooldown.setState(s => ({ revision: s.revision + 1 }));

function playing(id: string) {
  const status = getStatus(id);
  if (status === "online" || status === "idle" || status === "dnd") return getActivities(id).find(streamGame);
}

function eligible(channel: Channel, userId: string) {
  const guild = channel.guild_id, user = getUser(userId);
  if (channel.type === ChannelType.GUILD_STAGE_VOICE || !user || user.bot || user.system || userId === getCurrentUserId() ||
      !canJoinCall(channel, userId) || isBlockedOrIgnored(userId) || getRelationship(userId)?.is_spam_request) return false;
  if (isPrivateChannel(channel)) return !channel.is_message_request && !channel.is_spam;
  const target = getMember(guild, userId);
  return !!guild && !!target && !target.pending && !getRolePreview(guild) && getGuild(guild)?.afk_channel_id !== channel.id &&
    canSendMessages(channel) && hasPermission(computePermissions(channel, userId), Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.STREAM);
}

function sameGame(req: StreamRequest) {
  const game = playing(req.userId);
  return game?.application_id === req.applicationId && game?.session_id === req.activitySessionId && game?.party?.id === req.partyId;
}

interface Pending {
  request: StreamRequest;
  messageId: string;
  cancel(): void;
}
const pending = new Map<string, Pending>();

function follow(req: StreamRequest, messageId: string, signal: AbortSignal) {
  const time = streamDeadline(messageId) - Date.now();
  if (time <= 0 || time > 610_000 || signal.aborted) return;
  const cancel = () => {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    pending.delete(req.userId);
  };
  pending.get(req.userId)?.cancel();
  const timer = setTimeout(cancel, time);
  signal.addEventListener("abort", cancel, { once: true });
  pending.set(req.userId, { request: req, messageId, cancel });
  const state = getVoiceState(getChannel(req.channelId)?.guild_id, req.userId);
  if (state) checkStream(state);
}

function checkStream(state: VoiceState) {
  const target = pending.get(state.user_id);
  if (!target) return;
  const { request: req, messageId, cancel } = target;
  if ((getChannel(req.channelId)?.guild_id ?? null) !== (state.guild_id ?? null)) return;
  if (state.session_id !== req.voiceSessionId || state.channel_id !== req.channelId) return cancel();
  if (!state.self_stream) return;
  cancel();
  const message = getMessage(req.channelId, messageId), channel = getChannel(req.channelId);
  if (!channel || !eligible(channel, req.userId) || !sameGame(req) || streamDeadline(messageId) <= Date.now() ||
      message?.author.id !== getCurrentUserId() || message?.activity?.type !== 6 || message.application?.id !== req.applicationId ||
      !message.mentions.some(m => m.id === req.userId) || document.hidden) return;
  watchStream(req.channelId, state, true);
}

on<VoiceState>("VOICE_STATE_UPDATE", checkStream);
on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", ({ voice_states }) => {
  if (pending.size) for (const voice of voice_states ?? []) checkStream(voice);
});
on<Pick<Message, "id">>("MESSAGE_DELETE", ({ id }) => {
  for (const item of pending.values()) if (id === item.messageId) item.cancel();
});
on<{ ids: string[] }>("MESSAGE_DELETE_BULK", ({ ids }) => {
  for (const item of pending.values()) if (ids.includes(item.messageId)) item.cancel();
});
on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => {
  for (const item of pending.values()) item.cancel();
  if (cooldowns.size) { cooldowns.clear(); changed(); }
});

export function streamRequestAction(channel: Channel, userId: string) {
  const { currentUserId: account, authSession } = useUserStore.getState();
  const session = getVoiceSessionId(), connection = streamConnection(channel.id);
  const peer = getVoiceState(channel.guild_id, userId);
  if (!account || !authSession || !session || !peer?.session_id || peer.channel_id !== channel.id || peer.self_stream || !eligible(channel, userId)) return;
  const game = playing(userId);
  const app = game && getPublicActivity(game.application_id);
  const activitySessionId = game?.session_id;
  if (activitySessionId != null && typeof activitySessionId !== "string") return;
  if (game ? !app || isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed)
    : !channel.guild_id || getGuildExperimentBucket(channel.guild_id, nonGameStreams) !== 1) return;
  const request: StreamRequest = { userId, channelId: channel.id, voiceSessionId: peer.session_id,
    applicationId: game?.application_id, activitySessionId: activitySessionId ?? undefined, partyId: game?.party?.id };
  const connected = () => !!connection && !connection.signal.aborted && streamConnection(channel.id)?.id === connection.id &&
    getLocalVoiceState(channel.guild_id)?.channel_id === channel.id && session === getVoiceSessionId() && authSession === useUserStore.getState().authSession;
  const cooldown = () => (cooldowns.get(userId) ?? 0) > Date.now();
  const reason = cooldown() ? t("mVFTUg") : !connected() ? t("qRXats") : undefined;
  const send = async () => {
    if (!connection || reason || cooldown() || !connected()) return;
    const now = getVoiceState(channel.guild_id, userId);
    if (getChannel(channel.id) !== channel || !eligible(channel, userId) || now?.session_id !== request.voiceSessionId || now.self_stream ||
        now.channel_id !== channel.id || !sameGame(request) || (app ? getPublicActivity(app.id) !== app || isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed)
          : getGuildExperimentBucket(channel.guild_id ?? "", nonGameStreams) !== 1)) return;
    const start = Date.now();
    for (const [id, end] of cooldowns) if (end <= start) cooldowns.delete(id);
    cooldowns.set(userId, start + 30_000);
    changed();
    try {
      const { body } = await responseInSession(AppService.askToStream(account, session, connection.id, request));
      if (!connected()) return;
      if (snowflake(body?.id)) follow(request, body.id, connection.signal);
      showToast(t("8HU1M2"));
    } catch (error) {
      if (connected() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("I9hCsP"), { kind: "error" });
    }
  };
  return { reason, appName: app?.name, send };
}

function useRequest(channel: Channel, userId: string) {
  const select = () => eligible(channel, userId);
  const allowed = useAccess(select);
  useRelationshipStore(select);
  const peer = useVoiceStateStore(() => getVoiceState(channel.guild_id, userId));
  const game = usePresenceStore(() => playing(userId));
  usePublicActivity(allowed && peer?.channel_id === channel.id && !peer.self_stream ? game?.application_id : undefined);
  useVoiceSessionId();
  useUserStore(s => s.authSession);
  useLiveVoice(s => s.call?.phase === "connected" && s.call.channelId === channel.id);
  useGuildExperimentBucket(channel.guild_id ?? "", nonGameStreams);
  const end = useCooldown(() => cooldowns.get(userId) ?? 0);
  useDeadline(end > Date.now() ? end : Infinity);
  return allowed ? streamRequestAction(channel, userId) : undefined;
}

export function useAskToStreamItem(channel: Channel, userId: string): MenuEntry | undefined {
  const action = useRequest(channel, userId);
  if (!action) return;
  return { type: "item", id: "request-to-stream", icon: ScreenStreamIcon,
    label: action.appName ? t("8qq+H7", { applicationName: action.appName }) : t("DKHhec"), disabled: !!action.reason,
    subtext: action.reason, action: () => { void action.send(); } };
}

function RequestButton({ channel, userId, close }: { channel: Channel; userId: string; close(): void }) {
  const action = useRequest(channel, userId);
  if (!action) return null;
  const button = <Button size="small" fullWidth disabled={!!action.reason} onClick={() => { void action.send(); close(); }}>{t("DKHhec")}</Button>;
  return action.reason ? <Tooltip text={action.reason}><span>{button}</span></Tooltip> : button;
}

export function AskToStreamButton({ channelId, userId, close }: { channelId: string; userId: string; close(): void }) {
  const channel = useChannel(channelId);
  const present = useVoiceStateStore(() => getVoiceState(channel?.guild_id, userId)?.channel_id === channelId);
  return channel && present ? <RequestButton channel={channel} userId={userId} close={close} /> : null;
}
