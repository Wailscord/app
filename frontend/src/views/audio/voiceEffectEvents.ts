import { create } from "zustand";
import { echoLifetime, echoLimit, echoRollout, namedEffect } from "@/discord/soundEcho";
import type { SoundboardSound } from "@/discord/types";
import { surrogateToName } from "@/markdown/emoji";
import { getLocalVoiceState, getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel, useChannelStore } from "@/stores/channel";
import { subscribeAgreements } from "@/stores/channelAccess";
import { isJoinedGuild, useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { getGuildExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { useParticipantAudio } from "@/stores/participantAudio";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useUserStore } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { canJoinCall, voiceEntryAllowed } from "./calls";
import { onVoiceEffect } from "./voiceEffects";

export interface VoiceEffectEvent {
  channelId: string;
  userId: string;
  sessionId: string;
  emoji?: { id: string | null; name: string; animated: boolean };
  animationType?: number;
  animationId?: number;
}

const observers = new Set<(effect: VoiceEffectEvent) => void>();

export function subscribeVoiceEffects(channelId: string, handler: (effect: VoiceEffectEvent) => void) {
  const listener = (effect: VoiceEffectEvent) => { if (effect.channelId === channelId) handler(effect); };
  observers.add(listener);
  return () => { observers.delete(listener); };
}

function emojiOf(input: unknown): VoiceEffectEvent["emoji"] {
  if (!input || typeof input !== "object") return;
  const { name, id, animated } = input as Record<string, unknown>;
  if (typeof name !== "string" || !name || name.length > 80) return;
  if (id == null) return surrogateToName(name) ? { id: null, name, animated: false } : undefined;
  if (snowflake(id)) return { id, name, animated: animated === true };
}

export interface SoundEcho {
  channelId: string;
  guildId: string;
  sound: SoundboardSound;
  emoji?: VoiceEffectEvent["emoji"];
  author: string;
  latest?: string;
  participants: ReadonlyMap<string, string>;
  count: number;
  expires: number;
}

const hash = murmurhash3(echoRollout);
const enabled = (id: string) => getGuildExperimentBucket(id, hash) === 1;
const empty: ReadonlyMap<string, SoundEcho> = new Map();
export const useEchoes = create(() => ({ active: empty, expired: empty }));

function trim(entries: Map<string, SoundEcho>) {
  if (entries.size > echoLimit) for (const id of entries.keys()) {
    entries.delete(id);
    if (entries.size <= echoLimit) break;
  }
}

function peer(channelId: string, guild: string | null | undefined, user: string) {
  const member = getVoiceState(guild, user);
  if (member?.channel_id !== channelId || isBlockedOrIgnored(user) || useParticipantAudio.getState().users.get(user)?.soundboardMuted) return;
  return member.session_id;
}

function visible(entry: SoundEcho) {
  for (const [user, session] of entry.participants) {
    if (peer(entry.channelId, entry.guildId, user) !== session) return false;
  }
  return !!peer(entry.channelId, entry.guildId, entry.author);
}

export function currentEcho(entry: SoundEcho) {
  const actual = useEchoes.getState().active.get(entry.sound.sound_id);
  return !!actual && actual.sound === entry.sound && actual.expires > Date.now() &&
    enabled(actual.guildId) && visible(actual) && getLocalVoiceState(actual.guildId)?.channel_id === actual.channelId;
}

function advanceEcho(event: VoiceEffectEvent, guildId: string, data: Record<string, unknown>) {
  const sound = namedEffect(data);
  if (!sound) return;
  const { channelId, userId, sessionId, emoji } = event;
  const author = typeof data.author_id === "string" ? data.author_id : userId;
  if (!peer(channelId, guildId, author)) return;
  const now = Date.now();
  const { active, expired } = useEchoes.getState();
  const before = active.get(sound.sound_id);
  if (before && before.sound.guild_id !== sound.guild_id) return;
  const prev = before && before.expires > now ? before : undefined;
  const participants = new Map(prev?.participants);
  participants.set(userId, sessionId);
  const echo: SoundEcho = prev ? { ...prev, participants, count: prev.count + 1,
    latest: userId === prev.author ? prev.latest : userId, expires: now + echoLifetime } : {
    channelId, guildId, sound, author, emoji, participants, count: 1,
    latest: data.is_echo === true ? userId : undefined, expires: now + echoLifetime,
  };
  const next = new Map(active);
  if (!prev) next.delete(sound.sound_id);
  next.set(sound.sound_id, echo);
  trim(next);
  if (!expired.has(sound.sound_id)) return useEchoes.setState({ active: next });
  const retained = new Map(expired);
  retained.delete(sound.sound_id);
  useEchoes.setState({ active: next, expired: retained });
}

function expireEchoes() {
  const { active, expired } = useEchoes.getState();
  const remaining = new Map<string, SoundEcho>();
  const retained = new Map(expired);
  const now = Date.now();
  for (const [id, entry] of active) {
    if (entry.expires > now) remaining.set(id, entry);
    else retained.set(id, entry);
  }
  trim(retained);
  useEchoes.setState({ active: remaining, expired: retained });
}

function pruneEchoes() {
  const { active, expired } = useEchoes.getState();
  if (!active.size && !expired.size) return;
  const prune = (entries: typeof active) => {
    let next: Map<string, SoundEcho> | undefined;
    for (const [id, entry] of entries) if (!enabled(entry.guildId) || !visible(entry)) (next ??= new Map(entries)).delete(id);
    return next ?? entries;
  };
  const current = prune(active), old = prune(expired);
  if (current !== active || old !== expired) useEchoes.setState({ active: current, expired: old });
}

export function watchVoiceEffects(channelId: string, signal: AbortSignal) {
  const channel = getChannel(channelId);
  const owner = useUserStore.getState().authSession;
  const session = getVoiceSessionId();
  if (!channel || !owner || !session || signal.aborted) return;
  const guildId = channel.guild_id;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    const { active } = useEchoes.getState();
    if (timer != null || !active.size) return;
    let until = Infinity;
    for (const entry of active.values()) until = Math.min(until, entry.expires);
    timer = setTimeout(() => { timer = undefined; expireEchoes(); schedule(); }, Math.max(0, until - Date.now()));
  };
  const current = () => {
    const latest = getChannel(channelId);
    return !!latest && latest.guild_id === guildId && latest.type === channel.type &&
      useUserStore.getState().authSession === owner && getVoiceSessionId() === session &&
      getLocalVoiceState(guildId)?.channel_id === channelId && (!guildId || isJoinedGuild(guildId) && voiceEntryAllowed(guildId)) && canJoinCall(latest);
  };
  const receive = onVoiceEffect(channelId, (userId, data) => {
    if (!current()) return;
    const sessionId = peer(channelId, guildId, userId);
    if (!sessionId) return;
    const { animation_type: type, animation_id: id } = data;
    const event: VoiceEffectEvent = { channelId, userId, sessionId, emoji: emojiOf(data.emoji),
      animationType: type === 0 || type === 1 ? type : undefined,
      animationId: typeof id === "number" && Number.isSafeInteger(id) && id >= 0 ? id : undefined };
    if (guildId && data.guild_id === guildId && data.sound_id != null && enabled(guildId)) {
      advanceEcho(event, guildId, data);
      schedule();
    }
    if (event.emoji) for (const notify of observers) notify(event);
  });
  const reset = () => {
    clearTimeout(timer);
    timer = undefined;
    useEchoes.setState(useEchoes.getInitialState());
  };
  const restrict = () => {
    const { active, expired } = useEchoes.getState();
    if (active.size || expired.size) {
      if (!current()) reset();
      else pruneEchoes();
    }
  };
  const off = [useVoiceStateStore, useRelationshipStore, useUserStore, useParticipantAudio, useExperimentStore,
    useChannelStore, useGuildStore, useMemberStore, useRolePreviewStore].map((s) => s.subscribe(restrict));
  off.push(subscribeAgreements(restrict));
  signal.addEventListener("abort", () => { receive(); for (const stop of off) stop(); reset(); }, { once: true });
}
