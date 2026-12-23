import { useShallow } from "zustand/react/shallow";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { useChannelStore } from "@/stores/channel";
import { afterBatch, defineStore, touch } from "@/stores/core";
import { useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { speakerGain, useParticipantAudio } from "@/stores/participantAudio";
import { computePermissions } from "@/stores/permission";
import { getCurrentUserId } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { hasPermission, Permissions } from "@/utils/permissions";
import { inputChanged, useAudio } from "./media";

interface Speaker {
  channelId: string;
  sessionId: string;
  until: number;
}

const useSpeakers = defineStore(() => ({ v: 0, active: new Map<string, Speaker>(), priority: new Set<string>() }));
const holdMs = 200;

function ducked(userId: string) {
  const { priority } = useSpeakers.getState();
  return priority.size > 0 && !priority.has(userId);
}

export function voiceGain(userId: string) {
  return speakerGain(userId) * (ducked(userId) ? 0.1 : 1);
}

export function watchVoiceGain(userId: string, setGain: (gain: number) => void) {
  let reduced = ducked(userId);
  const volume = useParticipantAudio.subscribe(() => setGain(voiceGain(userId)));
  const priority = useSpeakers.subscribe(() => {
    const next = ducked(userId);
    if (reduced === next) return;
    reduced = next;
    setGain(voiceGain(userId));
  });
  return () => { volume(); priority(); };
}

export const watchSpeakers = (listener: () => void) => useSpeakers.subscribe(listener);

export function isSpeaking(userId: string, channelId?: string) {
  const speaker = useSpeakers.getState().active.get(userId);
  return !!speaker && (channelId == null || speaker.channelId === channelId);
}

export function useNewestSpeaker(channel: string, cameras: readonly VoiceState[]) {
  return useSpeakers(({ active }) => {
    let newest: VoiceState | undefined;
    for (const [user, speaker] of active) {
      if (speaker.channelId !== channel) continue;
      const camera = cameras.find(s => s.user_id === user && s.session_id === speaker.sessionId);
      if (camera) newest = camera;
    }
    return newest;
  });
}

export function useLongestSpeakers(channelId: string) {
  return useSpeakers(useShallow(({ active }) => {
    const me = getCurrentUserId(), speakers: string[] = [];
    for (const [user, speaker] of active) {
      if (speaker.channelId === channelId && user !== me && speakers.push(user) === 3) break;
    }
    return speakers;
  }));
}

export function useSpeakingProps(userId: string, channelId?: string) {
  const status = useSpeakers(({ priority }) => {
    if (isSpeaking(userId, channelId)) return priority.has(userId) ? "priority" : "speaking";
  });
  if (!status) return;
  const priority = status === "priority";
  return { "data-speaking": true, "data-priority": priority || undefined, "aria-description": t(priority ? "BVK71i" : "haLKZ0") };
}

export class CallSpeakers {
  private readonly active = useSpeakers.getState().active;
  private readonly priority = useSpeakers.getState().priority;
  private timer?: ReturnType<typeof setTimeout>;
  private localSession?: string;

  constructor(private channel: Channel, private account: string, private signal: AbortSignal) {
    const prune = () => this.prune(performance.now());
    const preferences = useAudio.subscribe((next, prev) => {
      if (next.deafened) this.clear();
      else if (next.muted !== prev.muted || inputChanged(next, prev)) this.mute();
    });
    const roster = useVoiceStateStore.subscribe(prune);
    const gains = useParticipantAudio.subscribe(prune);
    const permissions = [useChannelStore, useGuildStore, useMemberStore].map((store) => store.subscribe(() => {
      if (this.priority.size) afterBatch(prune);
    }));
    signal.addEventListener("abort", () => {
      preferences();
      roster();
      gains();
      for (const off of permissions) off();
      this.clear();
    }, { once: true });
  }

  sessionId(userId: string) {
    if (this.signal.aborted || useAudio.getState().deafened) return;
    const self = getVoiceState(this.channel.guild_id, this.account);
    if (self?.channel_id !== this.channel.id || self.deaf || self.self_deaf) return;
    this.localSession ??= self.session_id;
    if (self.session_id !== this.localSession) return;
    const state = userId === this.account ? self : getVoiceState(this.channel.guild_id, userId);
    if (state?.channel_id !== this.channel.id || state.mute || state.self_mute ||
        state.deaf || state.self_deaf || state.suppress || state.request_to_speak_timestamp != null) return;
    if (userId !== this.account && speakerGain(userId) === 0) return;
    return state.session_id;
  }

  sent(priority = false) {
    const id = this.sessionId(this.account);
    if (id) this.pulse(this.account, id, priority);
  }

  played(userId: string, sessionId: string, priority = false) {
    if (userId !== this.account && sessionId === this.sessionId(userId)) this.pulse(userId, sessionId, priority);
  }

  mute() {
    if (!this.active.delete(this.account)) return;
    this.priority.delete(this.account);
    touch(useSpeakers);
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.active.size) return;
    this.active.clear();
    this.priority.clear();
    touch(useSpeakers);
  }

  private canPrioritize(userId: string) {
    return !!this.channel.guild_id && hasPermission(computePermissions(this.channel, userId), Permissions.PRIORITY_SPEAKER);
  }

  private pulse(userId: string, sessionId: string, requested: boolean) {
    const until = performance.now() + holdMs;
    const current = this.active.get(userId);
    const hadPriority = this.priority.has(userId);
    const priority = requested && (hadPriority || this.canPrioritize(userId));
    if (current?.sessionId === sessionId) {
      current.until = until;
      if (hadPriority === priority) return;
    } else {
      this.active.set(userId, { channelId: this.channel.id, sessionId, until });
      this.timer ??= setTimeout(this.expire, holdMs);
    }
    if (priority) this.priority.add(userId);
    else this.priority.delete(userId);
    touch(useSpeakers);
  }

  private prune(now: number) {
    let next = Infinity;
    const before = this.active.size;
    const priority = this.priority.size;
    for (const [userId, speaker] of this.active) {
      if (speaker.until <= now || speaker.sessionId !== this.sessionId(userId)) {
        this.active.delete(userId);
        this.priority.delete(userId);
      } else {
        if (this.priority.has(userId) && !this.canPrioritize(userId)) this.priority.delete(userId);
        next = Math.min(next, speaker.until);
      }
    }
    if (this.active.size !== before || this.priority.size !== priority) touch(useSpeakers);
    return next;
  }

  private expire = () => {
    const now = performance.now();
    const next = this.prune(now);
    this.timer = next === Infinity ? undefined : setTimeout(this.expire, Math.ceil(next - now));
  };
}
