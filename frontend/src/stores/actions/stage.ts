import { ChannelType, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions, STAGE_MODERATOR, stageSpeakingRestricted } from "@/utils/permissions";
import { getChannel } from "../channel";
import { channelBarrier, useAccess } from "../channelAccess";
import { emit } from "../dispatcher";
import { Active, getGuildEvent, Stage } from "../events";
import { can } from "../permission";
import { getStage, stageRole, stageSession, useStageStore, type StageInstance } from "../stage";
import { getCurrentUser, useUserStore } from "../user";
import { getVoiceState } from "../voiceState";
import { useDataRestrictions } from "../dataRestrictions";
import { loadEvents } from "./events";
import { api, requestInSession } from "./messages";
import { getLocalVoiceState } from "./voiceStatus";

export function stageAgeRestricted() {
  return stageSpeakingRestricted(useDataRestrictions.getState().ageGates, getCurrentUser()?.age_verification_status);
}

const unconfirmed = (status: number | null | undefined) => status == null || status < 2 || status > 5;

export function useStageAge() {
  const status = useUserStore((s) => s.users.get(s.currentUserId ?? "")) && getCurrentUser()?.age_verification_status;
  const restricted = useDataRestrictions(stageAgeRestricted);
  return { restricted, unconfirmed: restricted && unconfirmed(status), teen: restricted && !unconfirmed(status) };
}

export function getVisibleStage(channelId: string, id: string, accountId: string | undefined) {
  const stage = getStage(channelId);
  if (!stage || stage.id !== id || !accountId || getCurrentUser()?.id !== accountId) return;
  const channel = getChannel(channelId);
  if (channel?.type === ChannelType.GUILD_STAGE_VOICE && channel.guild_id && channel.guild_id === stage.guild_id
    && !channelBarrier(channel, stage.guild_id)) return stage;
}

export function getAlertStage(guildId: string, channelId: string, id: string, accountId: string, invite: boolean) {
  const stage = getVisibleStage(channelId, id, accountId);
  const channel = getChannel(channelId);
  if (!stage || stage.guild_id !== guildId || !channel || !can(Permissions.CONNECT, channel)) return;
  if (invite) {
    const state = getLocalVoiceState(guildId);
    if (state?.channel_id !== channelId || stageRole(state) !== "invited") return;
  }
  return { stage, channel };
}

export function useVisibleStage(channelId: string, id: string, accountId: string | undefined) {
  const select = () => getVisibleStage(channelId, id, accountId);
  useStageStore(select);
  return useAccess(select);
}

function stageRoom(channelId: string, permission: bigint, guildId?: string) {
  const channel = getChannel(channelId);
  if (channel?.type !== ChannelType.GUILD_STAGE_VOICE || !channel.guild_id || channelBarrier(channel, channel.guild_id)
    || !can(Permissions.CONNECT | permission, channel) || (guildId && guildId !== channel.guild_id)) throw new Error(t("RW4lJz"));
  return channel;
}

function stageChannel(channelId: string, stage: StageInstance | undefined, permission: bigint) {
  if (getStage(channelId) !== stage) throw new Error(t("RW4lJz"));
  return stageRoom(channelId, permission, stage?.guild_id);
}

export async function saveStage(channelId: string, stage: StageInstance | undefined, topic: string, notify: boolean, eventId?: string) {
  const channel = stageChannel(channelId, stage, STAGE_MODERATOR | (notify ? Permissions.MENTION_EVERYONE : 0n));
  topic = topic.trim();
  if (!topic || topic.length > 120) throw new Error(t("bqQIwa"));
  const version = useStageStore.getState().v;
  const saved = stage
    ? await api<StageInstance>("PATCH", `/stage-instances/${channelId}`, { topic, privacy_level: stage.privacy_level })
    : await api<StageInstance>("POST", "/stage-instances", {
      channel_id: channelId, topic, privacy_level: 2, send_start_notification: notify, guild_scheduled_event_id: eventId,
    });
  if (!saved?.id || saved.channel_id !== channelId || saved.guild_id !== channel.guild_id ||
      (stage && saved.id !== stage.id) || (eventId && saved.guild_scheduled_event_id !== eventId)) {
    throw new Error(t("+gWbn7"));
  }
  if (version === useStageStore.getState().v && saved.guild_id === getChannel(channelId)?.guild_id) {
    emit(stage ? "STAGE_INSTANCE_UPDATE" : "STAGE_INSTANCE_CREATE", saved);
  }
  return saved;
}

export async function endStage(stage: StageInstance, checkEvent?: () => void) {
  const { authSession } = useUserStore.getState();
  const id = stage.guild_scheduled_event_id;
  const before = id && getGuildEvent(stage.guild_id, id);
  await requestInSession("DELETE", `/stage-instances/${stage.channel_id}`, undefined, undefined, undefined, undefined, () => {
    if (useUserStore.getState().authSession !== authSession) throw new Error(t("RW4lJz"));
    stageChannel(stage.channel_id, stage, STAGE_MODERATOR);
    checkEvent?.();
  });
  emit("STAGE_INSTANCE_DELETE", stage);
  if (!before || before.status !== Active || getStage(stage.channel_id)) return;
  const event = getGuildEvent(stage.guild_id, before.id);
  if (event?.status !== Active || event.entity_type !== Stage || event.channel_id !== stage.channel_id ||
      (event.entity_id != null && event.entity_id !== stage.id) || event.scheduled_start_time !== before.scheduled_start_time) return;
  if (event.recurrence_rule) {
    void loadEvents(stage.guild_id).catch((error) => console.error("Could not load the next Stage event", error));
  } else {
    emit("GUILD_SCHEDULED_EVENT_DELETE", event);
  }
}

type StageAction = "request" | "cancel" | "accept" | "decline" | "switch" | "host" | "return" | "invite" | "dismiss" | "move";

export async function changeStageVoice(stage: StageInstance, state: VoiceState, action: StageAction) {
  const { guild_id, channel_id } = stage;
  const me = getCurrentUser();
  const own = state.user_id === me?.id;
  const promote = action === "switch" || action === "host";
  const permission = !own || promote ? STAGE_MODERATOR : action === "request" ? Permissions.REQUEST_TO_SPEAK : 0n;
  if (stageSession(channel_id) !== stage.id) throw new Error(t("RW4lJz"));
  stageRoom(channel_id, permission, guild_id);
  if (!me || getVoiceState(guild_id, me.id)?.channel_id !== channel_id || state.channel_id !== channel_id
    || getVoiceState(guild_id, state.user_id) !== state) throw new Error(t("RW4lJz"));
  const role = stageRole(state);
  const path = `/guilds/${guild_id}/voice-states/${own ? "@me" : state.user_id}`;
  if (own) {
    if ((action === "request" || promote || action === "accept") && stageAgeRestricted()) throw new Error(t("0ghpuP"));
    if ((action === "request" && role === "audience") || (action === "cancel" && role === "requested")) {
      return api<void>("PATCH", path, { channel_id, request_to_speak_timestamp: action === "request" ? new Date().toISOString() : null });
    }
    if ((role === "invited" && (action === "accept" || action === "decline")) || (role === "audience" && promote)) {
      return api<void>("PATCH", path, {
        channel_id, suppress: action === "decline", request_to_speak_timestamp: null, ...(action === "host" && { silent: true }),
      });
    }
  } else {
    if (action === "invite" && role === "audience") {
      return api<void>("PATCH", path, { channel_id, suppress: false, request_to_speak_timestamp: new Date().toISOString() });
    }
    if (action === "dismiss" && role === "invited") return api<void>("PATCH", path, { channel_id, suppress: true });
    if (role === "requested" && (action === "invite" || action === "dismiss")) {
      return api<void>("PATCH", path, { channel_id, suppress: action === "dismiss" });
    }
  }
  if (role === "speaker" && action === (own ? "return" : "move")) {
    return api<void>("PATCH", path, { channel_id, suppress: true, self_video: false, self_stream: false });
  }
  throw new Error(t("RW4lJz"));
}
