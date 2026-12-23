import { ChannelType } from "@/discord/types";
import { activeChannelEvent, canEndEvent, endEvent, sameEventDetails } from "@/stores/actions/eventLifecycle";
import { canControlEvent } from "@/stores/actions/events";
import { endStage, getVisibleStage, stageAgeRestricted } from "@/stores/actions/stage";
import { getChannel } from "@/stores/channel";
import type { ScheduledEvent } from "@/stores/events";
import { can, canInChannel, computePermissions } from "@/stores/permission";
import { stageRole, type StageInstance } from "@/stores/stage";
import { getCurrentUser, getCurrentUserId } from "@/stores/user";
import { getVoiceState, getVoiceStatesForChannel } from "@/stores/voiceState";
import { hasPermission, Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { leaveVoice, useLiveVoice, type LiveCall } from "./liveVoice";

export type DisconnectPrompt =
  | { call: LiveCall; event: ScheduledEvent }
  | { call: LiveCall; stage: StageInstance };

const voiceAccess = Permissions.VIEW_CHANNEL | Permissions.CONNECT;

function disconnectEvent(channelId: string) {
  const channel = getChannel(channelId);
  if (channel?.type !== ChannelType.GUILD_VOICE) return;
  const event = activeChannelEvent(channelId);
  if (!event || !can(voiceAccess, channel) || !canEndEvent(event)) return;
  const me = getCurrentUserId();
  for (const { user_id } of getVoiceStatesForChannel(channelId)) {
    if (user_id !== me && hasPermission(computePermissions(channel, user_id), voiceAccess)) return;
  }
  return event;
}

function disconnectStage(channelId: string, stageId: string) {
  const me = getCurrentUser();
  if (!me) return;
  const teen = me.age_verification_status === 2 || me.age_verification_status === 5;
  if (teen && stageAgeRestricted()) return;
  const stage = getVisibleStage(channelId, stageId, me.id);
  const channel = getChannel(channelId);
  if (!stage || !channel || !can(Permissions.CONNECT | STAGE_MODERATOR, channel)) return;
  const self = getVoiceState(stage.guild_id, me.id);
  if (self?.channel_id !== channelId || stageRole(self) !== "speaker") return;
  for (const state of getVoiceStatesForChannel(channelId)) {
    if (state.user_id !== me.id && stageRole(state) === "speaker" &&
        hasPermission(computePermissions(channel, state.user_id), STAGE_MODERATOR)) return;
  }
  return stage;
}

export function requestDisconnect(call: LiveCall): DisconnectPrompt | undefined {
  if (useLiveVoice.getState().call !== call) return;
  if (call.stageId) {
    const stage = disconnectStage(call.channelId, call.stageId);
    if (stage) return { call, stage };
  } else {
    const event = disconnectEvent(call.channelId);
    if (event) return { call, event };
  }
  leaveVoice();
}

export function canConfirmDisconnect(prompt: DisconnectPrompt) {
  const { call } = prompt;
  if (useLiveVoice.getState().call !== call) return false;
  if ("stage" in prompt) return disconnectStage(call.channelId, prompt.stage.id) === prompt.stage;
  const { event } = prompt;
  const current = disconnectEvent(call.channelId);
  return !!current && current.entity_id === event.entity_id && sameEventDetails(event, current);
}

export async function confirmDisconnect(prompt: DisconnectPrompt, end: boolean) {
  if (!canConfirmDisconnect(prompt)) return;
  if (end) {
    if ("stage" in prompt) return endStage(prompt.stage);
    const { call, event } = prompt;
    await endEvent(event);
    if (useLiveVoice.getState().call !== call || !canInChannel(voiceAccess, call.channelId) ||
        !canControlEvent(event) || activeChannelEvent(call.channelId)) return;
  }
  leaveVoice();
}
