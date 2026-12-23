import { create } from "zustand";
import type { VoiceState } from "@/discord/types";
import type { StreamUpdate } from "@/platform/types";
import { getChannel } from "@/stores/channel";
import { on } from "@/stores/dispatcher";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";

interface Source {
  channelId: string;
  ownerId: string;
  sessionId: string;
}

interface Feedback {
  prompt?: { channelId: string; kind: "limited" | "full" | "failed"; source?: Source };
  tiles: ReadonlyMap<string, Source & { kind: "failed" | "closed" }>;
}

export const useStreamFeedback = create<Feedback>(() => ({ tiles: new Map() }));

export function clearStreamFailure(owner: string) {
  const { tiles } = useStreamFeedback.getState();
  if (!tiles.has(owner)) return;
  const next = new Map(tiles);
  next.delete(owner);
  useStreamFeedback.setState({ tiles: next });
}
const full = new Map<string, Source & { at: number }>();
let current: AbortSignal | undefined;

function prune(changed?: VoiceState[]) {
  const { prompt, tiles } = useStreamFeedback.getState();
  if (!full.size && !prompt?.source && !tiles.size) return;
  function stale({ channelId, ownerId, sessionId }: Source) {
    const guild = getChannel(channelId)?.guild_id;
    const ended = (v: VoiceState | undefined) => !v?.self_stream || v.channel_id !== channelId || v.session_id !== sessionId;
    return ended(getVoiceState(guild, ownerId)) || changed?.some((v) =>
      v.user_id === ownerId && (v.guild_id ?? null) === (guild ?? null) && ended(v));
  }
  for (const [id, source] of full) if (stale(source)) full.delete(id);
  for (const [id, tile] of tiles) if (stale(tile)) clearStreamFailure(id);
  if (prompt?.source && stale(prompt.source)) useStreamFeedback.setState({ prompt: undefined });
}

function bind(signal: AbortSignal) {
  if (current === signal) return;
  current = signal;
  const off = useVoiceStateStore.subscribe(() => prune());
  signal.addEventListener("abort", () => {
    off();
    if (current !== signal) return;
    current = undefined;
    full.clear();
    useStreamFeedback.setState({ tiles: new Map() }, true);
  }, { once: true });
}

on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", (d) => prune(d.voice_states));

on<{ stream_key: string }>(["STREAM_CREATE", "STREAM_UPDATE"], ({ stream_key }) => {
  if (!full.size || typeof stream_key !== "string") return;
  const id = stream_key.slice(stream_key.lastIndexOf(":") + 1);
  const previous = full.get(id);
  if (!previous || Date.now() - previous.at < 10_000) return;
  const guild = getChannel(previous.channelId)?.guild_id;
  const prefix = guild ? `guild:${guild}` : "call";
  if (stream_key === `${prefix}:${previous.channelId}:${id}`) full.delete(id);
});

export function streamEnded(signal: AbortSignal, channelId: string, reason: StreamUpdate["reason"], owner?: Source) {
  if (signal.aborted || !reason) return;
  const source = owner && { channelId, ownerId: owner.ownerId, sessionId: owner.sessionId };
  bind(signal);
  if (reason === "full" || reason === "limited" || (reason === "failed" && !source)) {
    if (reason === "full" && source) {
      const previous = full.get(source.ownerId);
      full.set(source.ownerId, { ...source, at: Date.now() });
      if (previous?.sessionId === source.sessionId) return;
    }
    useStreamFeedback.setState({ prompt: { kind: reason, channelId, source } });
  } else if (source) {
    useStreamFeedback.setState(s => ({ tiles: new Map(s.tiles).set(source.ownerId, { ...source, kind: reason }) }));
  }
}
