import { create } from "zustand";
import type { VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import type { VoiceUpdate } from "@/platform/types";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel, useChannelStore } from "@/stores/channel";
import { on } from "@/stores/dispatcher";
import { useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { DrawingPipe } from "./drawing/channel";
import { activeRoom, roomGrid } from "./living/room";
import { defaultStreamVolume, setParticipantVolume, toggleParticipantMute, useParticipantAudio } from "@/stores/participantAudio";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { stageRole, stageSession, useStageStore } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { volumePercent } from "@/utils/volume";
import { canJoinCall, voiceEntryAllowed } from "./calls";
import { VideoTiles, type StreamDetail } from "./callVideo";
import { streamConnection, useLiveVoice } from "./liveVoice";
import { useAudio } from "./media";
import { clearStreamFailure, streamEnded } from "./streamFeedback";
import { StreamHealth, type StreamProblem } from "./streamHealth";
import { viewerSessions } from "./viewerSessions";

interface Selection {
  watch: number;
  account: string;
  channelId: string;
  ownerId: string;
  sessionId: string;
}

interface Playback extends Selection {
  drawing?: DrawingPipe;
  phase: VoiceUpdate["phase"];
  paused: boolean;
  reconnecting?: boolean;
  viewers?: ReadonlyMap<string, string>;
  source?: { height: number; fps: number };
  problem?: StreamProblem;
}

export const useWatching = create<{ streams: readonly Playback[] }>(() => ({ streams: [] }));
let sequence = 0;
const active = new Map<number, { selection: Selection; controller: AbortController; tiles: VideoTiles }>();

function eligible({ account, channelId, ownerId, sessionId }: Selection) {
  const { call } = useLiveVoice.getState();
  if (call?.channelId !== channelId || call.phase !== "connected" || getCurrentUserId() !== account ||
    ownerId === account || isBlockedOrIgnored(ownerId)) return false;
  const channel = getChannel(channelId);
  if (!channel || !canJoinCall(channel, ownerId)) return false;
  const guildId = channel.guild_id;
  const owner = getVoiceState(guildId, ownerId);
  if (!owner?.self_stream || owner.session_id !== sessionId || owner.channel_id !== channelId ||
    getLocalVoiceState(guildId)?.channel_id !== channelId) return false;
  return !call.stageId || (stageSession(channelId) === call.stageId && stageRole(owner) === "speaker");
}

function gainFor(owner: string) {
  if (useAudio.getState().deafened || !useLiveVoice.getState().call?.canHear) return 0;
  const audio = useParticipantAudio.getState().streams.get(owner);
  return audio?.muted ? 0 : (audio?.volume ?? defaultStreamVolume) / 100;
}

export function useStreamAudio(owner: string) {
  const audio = useParticipantAudio(s => s.streams.get(owner));
  return { muted: audio?.muted ?? false, volume: Math.round(volumePercent(audio?.volume ?? defaultStreamVolume)) };
}

export function setStreamVolume(watch: number, percent: number) {
  const s = active.get(watch)?.selection;
  if (s) setParticipantVolume(s.account, s.ownerId, percent, "stream");
}

export function toggleStreamMute(watch: number) {
  const s = active.get(watch)?.selection;
  if (s) toggleParticipantMute(s.account, s.ownerId, "stream");
}

export function attachStream(watch: number, canvas: HTMLCanvasElement, visible: (show: boolean) => void, detail?: StreamDetail) {
  const player = active.get(watch);
  if (player && eligible(player.selection)) return player.tiles.watch(player.selection.ownerId, canvas, visible, detail);
}

export function stopWatching(watch: number) {
  active.get(watch)?.controller.abort();
}

on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", ({ voice_states }) => {
  if (!active.size || !voice_states) return;
  const stage = useLiveVoice.getState().call?.stageId;
  for (const { selection: s, controller } of active.values()) {
    const guildId = getChannel(s.channelId)?.guild_id ?? null;
    for (const v of voice_states) {
      if ((v.guild_id ?? null) !== guildId || v.user_id !== s.ownerId) continue;
      if (!v.self_stream || v.channel_id !== s.channelId || v.session_id !== s.sessionId || stage && stageRole(v) !== "speaker") {
        controller.abort();
        break;
      }
    }
  }
});

export function watchStream(channelId: string, owner: VoiceState, add = false) {
  const connection = streamConnection(channelId);
  const account = getCurrentUserId();
  if (!connection || !account || !owner.session_id || typeof VideoDecoder === "undefined") return;
  const guildId = getChannel(channelId)?.guild_id;
  if (guildId && !voiceEntryAllowed(guildId)) return;
  const ownerId = owner.user_id;
  const { streams } = useWatching.getState();
  if (streams.some(s => s.ownerId === ownerId)) return;
  const selection = { watch: sequence + 1, account, channelId, ownerId, sessionId: owner.session_id };
  if (!eligible(selection)) return;
  sequence = selection.watch;
  const multiple = add || streams.length >= 2;
  if (!multiple && streams.length) stopWatching(streams[0].watch);
  clearStreamFailure(ownerId);
  if (connection.signal.aborted) return;
  const room = activeRoom(channelId);
  if (room) roomGrid(room, true);
  startPlayback(connection, selection);
  return !multiple;
}

function watchGain(selection: Selection, controller: AbortController, apply: (gain: number) => void) {
  const audio = { gain: gainFor(selection.ownerId), epoch: 0 };
  function sync() {
    if (!eligible(selection)) return controller.abort();
    const next = gainFor(selection.ownerId);
    if (audio.gain === next) return;
    if (!next) audio.epoch++;
    audio.gain = next;
    apply(next);
  }
  const stores = [useLiveVoice, useVoiceStateStore, useRelationshipStore, useChannelStore, useStageStore,
    useUserStore, useMemberStore, useGuildStore, useAudio, useParticipantAudio];
  const off = stores.map((store) => store.subscribe(sync));
  controller.signal.addEventListener("abort", () => { for (const unsubscribe of off) unsubscribe(); }, { once: true });
  return audio;
}

function startPlayback(connection: NonNullable<ReturnType<typeof streamConnection>>, selection: Selection) {
  const { id, signal, io } = connection;
  const { ownerId, channelId, watch } = selection;
  const controller = new AbortController();
  const tiles = new VideoTiles(controller.signal);
  active.set(watch, { selection, controller, tiles });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const audio = watchGain(selection, controller, (gain) => io?.setStreamGain(watch, gain));
  const disconnect = () => controller.abort();
  signal.addEventListener("abort", disconnect, { once: true });
  controller.signal.addEventListener("abort", () => {
    signal.removeEventListener("abort", disconnect);
    clearTimeout(timer);
    io?.stopStream(watch);
    active.delete(watch);
    useWatching.setState(s => ({ streams: s.streams.filter(p => p.watch !== watch) }));
    if (!signal.aborted) void DiscordService.stopWatching(id, watch).catch(() => showToast(t("0jrNET"), { kind: "error" }));
  }, { once: true });
  const drawing = useLiveVoice.getState().call?.drawingAvailable ? new DrawingPipe(selection.account, controller.signal) : undefined;
  let playback: Playback = { ...selection, drawing, phase: "connecting", paused: false };
  useWatching.setState(s => ({ streams: [...s.streams, playback] }));

  const health = new StreamHealth();
  function publish(next: Playback) {
    playback = next;
    useWatching.setState(s => ({ streams: s.streams.map(p => p.watch === watch ? playback : p) }));
  }

  async function exchange() {
    const started = performance.now();
    const { epoch } = audio;
    const update = await DiscordService.exchangeStream(id, {
      watch: selection.watch, ownerId, sessionId: selection.sessionId, sink: tiles.sinks[ownerId], audio: audio.gain > 0,
      drawing: drawing?.input(),
    });
    if (controller.signal.aborted) return;
    const { phase, paused = false, frames, video, reconnecting, reason } = update;
    if (phase === "ended") {
      controller.abort();
      if (reason !== "closed" || !useLiveVoice.getState().call?.stageId) streamEnded(signal, channelId, reason, selection);
      return;
    }
    if (phase === "unsupported") {
      controller.abort();
      showToast("Wailscord can only play streams with VP9 video and Opus audio.", { kind: "error" });
      return;
    }
    if (playback.phase !== phase || playback.paused !== paused || playback.reconnecting !== reconnecting || update.viewerIds != null) {
      if (paused || phase !== "connected") io?.stopStream(watch);
      const viewers = phase !== "connected" ? undefined : update.viewerIds == null ? playback.viewers : viewerSessions(channelId, ownerId, update.viewerIds);
      publish({ ...playback, phase, paused, reconnecting, viewers });
      if (controller.signal.aborted) return;
    }
    const playing = !paused && phase === "connected";
    drawing?.update(playing ? update.drawing : undefined);
    if (playing && video) tiles.play(video);
    if (video?.source) publish({ ...playback, source: video.source });
    if (update.details) health.details(update.details);
    health.count(video?.frames?.length ?? 0);
    const problem = health.check(started, playing && tiles.size ? playback.source?.fps ?? 30 : undefined);
    if (playback.problem !== problem) publish({ ...playback, problem });
    if (controller.signal.aborted) return;
    if (playing && audio.gain && frames && io && epoch === audio.epoch) {
      for (const frame of frames) if (frame.userId === ownerId) io.playStream(watch, frame, audio.gain);
    }
    const period = playing && (tiles.size || audio.gain > 0) ? 20 : 100;
    timer = setTimeout(poll, Math.max(0, period - (performance.now() - started)));
  }
  function poll() {
    void exchange().catch(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      showToast(t("0jrNET"), { kind: "error" });
    });
  }
  if (!controller.signal.aborted) poll();
}
