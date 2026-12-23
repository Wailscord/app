import { ChannelType, type Channel, type User, type VoiceState } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { canJoinCall } from "@/views/audio/calls";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { useWatching } from "@/views/audio/watchStream";
import type { Invite } from "./actions/guilds";
import { getLocalVoiceState, getVoiceSessionId, useVoiceSessionId } from "./actions/voiceStatus";
import { getChannel } from "./channel";
import { channelBarrier, useAccess } from "./channelAccess";
import { afterBatch, defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild, isGuestGuild, isJoinedGuild } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import type { GatewayGuild, PassiveUpdate, ReadyPayload, ReadySupplemental } from "./normalize";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { getCurrentUser, getUser, useUserStore } from "./user";
import { getVoiceState, useVoiceStateStore } from "./voiceState";

export interface VoiceInviteTarget {
  guildId: string;
  channelId: string;
  channelType: number;
  streamUserId?: string;
  guest?: boolean;
}

function voiceType(type: number): boolean {
  return type === ChannelType.GUILD_VOICE || type === ChannelType.GUILD_STAGE_VOICE;
}

export function inviteVoiceTarget(invite: Invite | undefined, expected?: VoiceInviteTarget): VoiceInviteTarget | undefined {
  if (!invite || (invite.type !== undefined && invite.type !== 0) ||
    (invite.target_type !== undefined && invite.target_type !== 1) || invite.target_application != null ||
    invite.guild_scheduled_event != null || (invite.roles != null && (!Array.isArray(invite.roles) || invite.roles.length !== 0)) ||
    (invite.flags !== undefined && (!Number.isSafeInteger(invite.flags) || invite.flags < 0 || (invite.flags & 8) !== 0))) return;
  const guildId = invite.guild?.id;
  const channel = invite.channel;
  if (!snowflake(guildId) || !channel || !snowflake(channel.id) || !voiceType(channel.type) ||
    (invite.guild_id !== undefined && invite.guild_id !== guildId) ||
    (channel.guild_id !== undefined && channel.guild_id !== guildId) ||
    (invite.profile != null && invite.profile.id !== guildId) || channel.recipients != null || channel.recipient_ids != null ||
    (channel.parent_id != null && !snowflake(channel.parent_id))) return;
  const streamUserId = invite.target_type === 1 ? invite.target_user?.id : undefined;
  if (invite.target_type === 1 ? !snowflake(streamUserId) : invite.target_user !== undefined) return;
  const guest = ((invite.flags ?? 0) & 1) !== 0;
  if (expected && (expected.guildId !== guildId || expected.channelId !== channel.id || expected.channelType !== channel.type ||
    expected.streamUserId !== streamUserId || !!expected.guest !== guest)) return;
  return expected ?? { guildId, channelId: channel.id, channelType: channel.type, ...(streamUserId ? { streamUserId } : {}), ...(guest ? { guest: true } : {}) };
}

const voiceSources = new WeakMap<VoiceState, object>();
const useInviteSession = defineStore(() => ({
  v: 0, accountId: null as string | null, authSession: null as ReturnType<typeof useUserStore.getState>["authSession"],
  generation: -1, sessionId: "", source: {},
}));
on<ReadyPayload>("READY", (ready) => afterBatch(() => {
  const user = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  useInviteSession.setState({
    accountId: ready.user.id === user.currentUserId ? user.currentUserId : null,
    authSession: user.authSession, generation: gateway.generation,
    sessionId: ready.session_id === gateway.sessionId ? gateway.sessionId : "", source: {},
  });
  const session = useInviteSession.getState();
  for (const [guildId, states] of useVoiceStateStore.getState().states) {
    if (guildId === "@me") continue;
    for (const state of states.values()) voiceSources.set(state, session.source);
  }
  touch(useInviteSession);
}));

on("RESUMED", () => afterBatch(() => {
  const previous = useInviteSession.getState();
  const user = useUserStore.getState();
  if (previous.accountId !== user.currentUserId || !previous.authSession || previous.authSession !== user.authSession) return;
  useInviteSession.setState({
    generation: useLurkingStore.getState().generation, sessionId: getVoiceSessionId() ?? "", source: {},
  });
}));

function markSources(states: VoiceState[], guildId?: string) {
  afterBatch(() => {
    if (!currentAccount()) return;
    let changed = false;
    for (const source of states) {
      const scope = guildId ?? source.guild_id;
      if (!scope) continue;
      const current = getVoiceState(scope, source.user_id);
      if (!current || current.guild_id !== scope || current.channel_id !== source.channel_id ||
        current.session_id !== source.session_id || current.self_stream !== source.self_stream) continue;
      voiceSources.set(current, useInviteSession.getState().source);
      changed = true;
    }
    if (changed) touch(useInviteSession);
  });
}

on<VoiceState>("VOICE_STATE_UPDATE", (state) => markSources([state]));
on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", ({ voice_states }) => markSources(voice_states ?? []));
on<PassiveUpdate>("PASSIVE_UPDATE_V2", (update) => markSources(update.updated_voice_states ?? [], update.guild_id));
on<ReadySupplemental>("READY_SUPPLEMENTAL", ({ guilds }) => {
  for (const guild of guilds ?? []) markSources(guild.voice_states ?? [], guild.id);
});
on<GatewayGuild>("GUILD_CREATE", (guild) => {
  if (!guild.unavailable) markSources(guild.voice_states ?? [], guild.id);
});

function currentAccount(): string | undefined {
  const ready = useInviteSession.getState();
  const user = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  if (ready.accountId && getCurrentUser()?.id === ready.accountId && ready.authSession && ready.authSession === user.authSession &&
    gateway.connected && ready.generation === gateway.generation && ready.sessionId && ready.sessionId === gateway.sessionId &&
    ready.sessionId === getVoiceSessionId()) return ready.accountId;
}

export function currentVoiceParticipant(state: VoiceState) {
  return !!currentAccount() && voiceSources.get(state) === useInviteSession.getState().source &&
    getVoiceState(state.guild_id, state.user_id) === state;
}

function joinedTarget(target: VoiceInviteTarget): boolean {
  const account = currentAccount();
  const guild = getGuild(target.guildId);
  const member = getMember(target.guildId, account);
  return !!account && isJoinedGuild(target.guildId) && !!guild && (!!member || guild.owner_id === account);
}

export function voiceInviteChannel(target: VoiceInviteTarget): Channel | undefined {
  if (!snowflake(target.guildId) || !snowflake(target.channelId) || !voiceType(target.channelType) ||
    (target.streamUserId !== undefined && !snowflake(target.streamUserId))) return;
  if (!joinedTarget(target) && (!currentAccount() || target.guest !== true || !isGuestGuild(target.guildId))) return;
  const channel = getChannel(target.channelId);
  if (channel?.guild_id !== target.guildId || channel.type !== target.channelType ||
    getMember(target.guildId, currentAccount())?.pending || channelBarrier(channel, target.guildId)) return;
  return channel;
}

function streamInChannel(target: VoiceInviteTarget): VoiceState | undefined {
  const ownerId = target.streamUserId;
  if (!ownerId || isBlockedOrIgnored(ownerId)) return;
  const owner = getUser(ownerId);
  if (!owner || owner.bot || owner.system || !getMember(target.guildId, ownerId)) return;
  const state = getVoiceState(target.guildId, ownerId);
  if (state?.user_id === ownerId && state.guild_id === target.guildId && state.channel_id === target.channelId &&
    voiceSources.get(state) === useInviteSession.getState().source &&
    state.self_stream === true && typeof state.session_id === "string" && state.session_id.length > 0) return state;
}

export function liveInviteStream(target: VoiceInviteTarget): VoiceState | undefined {
  if (voiceInviteChannel(target)) return streamInChannel(target);
}

interface VoiceInviteState {
  channel?: Channel;
  joined: boolean;
  participants: User[];
  stream?: VoiceState;
  watching: boolean;
  connected: boolean;
  canJoin: boolean;
}
const noParticipants: User[] = [];

export function useVoiceInviteState(target: VoiceInviteTarget | undefined): VoiceInviteState {
  useInviteSession();
  useLurkingStore();
  useVoiceSessionId();
  useVoiceStateStore((state) => state.v);
  useRelationshipStore((state) => state.v);
  useUserStore((state) => state.v);
  useMemberStore((state) => state.v);
  const call = useLiveVoice((state) => state.call);
  const playback = useWatching(s => s.streams.find(w => w.ownerId === target?.streamUserId));
  const channel = useAccess(() => target && voiceInviteChannel(target));
  const joined = !!target && joinedTarget(target);
  if (!target || !channel) return { joined, participants: noParticipants, watching: false, connected: false, canJoin: false };
  const participants: User[] = [];
  for (const state of useVoiceStateStore.getState().states.get(target.guildId)?.values() ?? []) {
    if (state.guild_id !== target.guildId || state.channel_id !== target.channelId || isBlockedOrIgnored(state.user_id) ||
      voiceSources.get(state) !== useInviteSession.getState().source || !getMember(target.guildId, state.user_id)) continue;
    const user = getUser(state.user_id);
    if (user) participants.push(user);
  }
  const account = currentAccount();
  const local = getLocalVoiceState(target.guildId);
  const connected = call?.channelId === channel.id && call.phase === "connected" && local?.user_id === account &&
    local?.guild_id === target.guildId && local.channel_id === channel.id &&
    voiceSources.get(local) === useInviteSession.getState().source;
  const stream = streamInChannel(target);
  const watching = connected && !!stream && !!playback && playback.account === account && playback.channelId === channel.id &&
    playback.ownerId === stream.user_id && playback.sessionId === stream.session_id;
  return { channel, joined, participants, stream, watching, connected, canJoin: canJoinCall(channel) };
}
