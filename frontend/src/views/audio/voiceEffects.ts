import type { SoundboardSound } from "@/discord/types";
import { getChannel } from "@/stores/channel";
import { onDispatch } from "@/stores/dispatcher";
import { useParticipantAudio } from "@/stores/participantAudio";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { soundId } from "@/stores/soundboard";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { useAudio } from "./media";
import { playSoundboard } from "./soundPreview";

const maxEffects = 4;
const effectTimeout = 15_000;

export function onVoiceEffect(channelId: string, receive: (userId: string, data: Record<string, unknown>) => void) {
  const guildId = getChannel(channelId)?.guild_id;
  let sequence = 0;
  return onDispatch(({ t, d, s }) => {
    if (t !== "VOICE_CHANNEL_EFFECT_SEND" || !d || typeof d !== "object" || s > 0 && s <= sequence) return;
    const data = d as Record<string, unknown>;
    if (data.channel_id !== channelId || data.guild_id != null && data.guild_id !== guildId || !snowflake(data.user_id)) return;
    if (s > 0) sequence = s;
    receive(data.user_id, data);
  });
}

export function createVoiceEffects(channelId: string, accountId: string, signal: AbortSignal, listening: () => boolean) {
  const active = new Map<AbortController, string>();
  const guildId = getChannel(channelId)?.guild_id;

  function audible(userId: string) {
    if (signal.aborted || useAudio.getState().deafened || !listening()) return false;
    return userId === accountId || (getVoiceState(guildId, userId)?.channel_id === channelId &&
      !isBlockedOrIgnored(userId) && !useParticipantAudio.getState().users.get(userId)?.soundboardMuted);
  }

  function play(userId: string, sound: unknown, volume: unknown) {
    const id = soundId(sound);
    if (!id || typeof volume !== "number" || !(volume > 0 && volume <= 1)) return;
    if (active.size >= maxEffects || !audible(userId)) return;
    const controller = new AbortController();
    active.set(controller, userId);
    const timeout = setTimeout(() => controller.abort(), effectTimeout);
    controller.signal.addEventListener("abort", () => {
      clearTimeout(timeout);
      active.delete(controller);
    }, { once: true });
    void playSoundboard({ id, volume }, controller, () => audible(userId)).catch(() => controller.abort());
  }

  function restrict() {
    for (const [controller, userId] of active) if (!audible(userId)) controller.abort();
  }
  function stopAll() {
    for (const controller of active.keys()) controller.abort();
  }

  if (!signal.aborted) {
    const unsubscribe = onVoiceEffect(channelId, (userId, data) => {
      if (userId !== accountId) play(userId, data.sound_id, data.sound_volume ?? 1);
    });
    signal.addEventListener("abort", unsubscribe, { once: true });
    for (const store of [useParticipantAudio, useRelationshipStore, useVoiceStateStore]) {
      signal.addEventListener("abort", store.subscribe(restrict), { once: true });
    }
    globalThis.navigator?.mediaDevices?.addEventListener("devicechange", stopAll, { signal });
    signal.addEventListener("abort", stopAll, { once: true });
  }

  return {
    local(sound: SoundboardSound) {
      play(accountId, sound.sound_id, sound.volume);
    },
  };
}
