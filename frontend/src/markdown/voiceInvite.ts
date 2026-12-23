import { t } from "@/i18n";
import type { Channel, VoiceState } from "@/discord/types";
import { channelPath, getRoute, navigate } from "@/router";
import { usableInvite, type Invite } from "@/stores/actions/guilds";
import { openDiscoveryScreening } from "@/stores/actions/lurking";
import { onboardingRequired } from "@/stores/guildOnboarding";
import { getLocalVoiceState, getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { onDispatch } from "@/stores/dispatcher";
import { useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember, useMemberStore } from "@/stores/member";
import { useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { inviteVoiceTarget, liveInviteStream, voiceInviteChannel, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { useVoiceStateStore } from "@/stores/voiceState";
import { canJoinCall } from "@/views/audio/calls";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { watchStream } from "@/views/audio/watchStream";
import { waitForDestination } from "./inviteDestination";

export async function watchAfterVoiceJoin(target: VoiceInviteTarget, stream: VoiceState, sessionId: string, current: () => unknown,
  signal: AbortSignal, join: (valid: () => boolean) => void) {
  const ended = new AbortController();
  const valid = () => !ended.signal.aborted && !!current() && !!voiceInviteChannel(target) && liveInviteStream(target)?.session_id === stream.session_id;
  const interrupted = (v: VoiceState, guildId = v.guild_id) => v.user_id === stream.user_id && guildId === target.guildId &&
    (!v.self_stream || v.channel_id !== target.channelId || v.session_id !== stream.session_id);
  const off = onDispatch(({ t: type, d }) => {
    const data = d as VoiceState & { voice_states?: VoiceState[]; updated_voice_states?: VoiceState[] };
    if ((type === "VOICE_STATE_UPDATE" && interrupted(data)) ||
      (type === "VOICE_STATE_UPDATE_BATCH" && data.voice_states?.some((v) => interrupted(v))) ||
      (type === "PASSIVE_UPDATE_V2" && data.updated_voice_states?.some((v) => interrupted(v, data.guild_id)))) ended.abort();
  });
  function connected() {
    const call = useLiveVoice.getState().call;
    const state = getLocalVoiceState(target.guildId);
    return call?.channelId === target.channelId && call?.phase === "connected" && state?.channel_id === target.channelId &&
      state?.session_id === sessionId && getVoiceSessionId() === sessionId;
  }
  try {
    join(valid);
    const settled = () => !valid() || connected();
    if (!settled()) await waitForDestination(settled, AbortSignal.any([signal, ended.signal]), useLiveVoice, useVoiceStateStore, useRelationshipStore, useMemberStore, useGuildStore);
    if (valid() && connected()) watchStream(target.channelId, stream);
  } finally { off(); }
}

export function watchMemberStream(channel: Channel, stream: VoiceState) {
  const sessionId = getVoiceSessionId(), { authSession } = useUserStore.getState(), guildId = channel.guild_id;
  if (!guildId || !sessionId) return;
  const request = voiceJoinRequest(channel.id);
  const current = () => sessionId === getVoiceSessionId() && authSession === useUserStore.getState().authSession;
  navigate(channelPath(guildId, channel.id));
  watchAfterVoiceJoin({ guildId, channelId: channel.id, channelType: channel.type, streamUserId: stream.user_id }, stream, sessionId, current,
    new AbortController().signal, (valid) => { if (request) joinVoiceShortcut(() => valid() ? request() : undefined); }).catch(console.error);
}

export async function openVoiceInvite(invite: Invite, target: VoiceInviteTarget, account: string, signal: AbortSignal, join: boolean) {
  let origin = getRoute();
  const { authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  function current() {
    const gateway = useLurkingStore.getState();
    return !signal.aborted && getRoute() === origin && account === getCurrentUserId() && authSession &&
      authSession === useUserStore.getState().authSession && generation === gateway.generation && sessionId &&
      sessionId === gateway.sessionId && usableInvite(invite) && !!inviteVoiceTarget(invite, target);
  }
  const screening = () => !target.guest && (invite.show_verification_form || getMember(target.guildId, account)?.pending);
  const ready = () => !current() || screening() || onboardingRequired(target.guildId) || !!voiceInviteChannel(target);
  if (!ready()) await waitForDestination(ready, signal, useGuildStore, useMemberStore);
  if (!current()) return;
  if (!invite.show_verification_form && onboardingRequired(target.guildId)) {
    navigate(channelPath(target.guildId, target.channelId));
    return;
  }
  if (screening()) { openDiscoveryScreening(target.guildId, invite.code); return; }
  const channel = voiceInviteChannel(target);
  if (!channel) throw new Error(t("Yrz9rv"));
  const stream = target.streamUserId ? liveInviteStream(target) : undefined;
  navigate(channelPath(target.guildId, target.channelId));
  origin = getRoute();
  if (!join || !current() || onboardingRequired(target.guildId) || !canJoinCall(channel)) return;
  const joinTarget = (valid: () => boolean) => {
    const request = voiceJoinRequest(channel.id);
    if (request) joinVoiceShortcut(() => valid() && !onboardingRequired(target.guildId) ? request() : undefined);
  };
  if (stream) await watchAfterVoiceJoin(target, stream, sessionId, current, signal, joinTarget);
  else joinTarget(() => !!current() && !!voiceInviteChannel(target));
}
