import type { CaptureDevice } from "./CaptureDevice";
import { create } from "zustand";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { DiscordService, isMock } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import type { ScreenProfile, ScreenQuality, VoiceUpdate } from "@/platform/types";
import { onRouteChange } from "@/router";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { stageAgeRestricted } from "@/stores/actions/stage";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel, useChannelStore } from "@/stores/channel";
import { on } from "@/stores/dispatcher";
import { getGuild, useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { setSharePreference, useParticipantVideo } from "@/stores/participantVideo";
import { can } from "@/stores/permission";
import { useRelationshipStore } from "@/stores/relationship";
import { stageRole, stageSession, useStageStore } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { setting, useUserSettingsStore } from "@/stores/userSettings";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { capturePicture, setClipSource, type ClipSource } from "@/views/clips/capture";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { canJoinCall } from "./calls";
import { pickScreen } from "./cameraCodec";
import { DrawingPipe } from "./drawing/channel";
import { streamConnection, useLiveVoice } from "./liveVoice";
import { allowedQuality, saveScreenChoice, screenQuality, standardQuality, type CustomQuality, type ScreenChoice } from "./screenQuality";
import { streamEnded } from "./streamFeedback";
import { StreamHealth, type StreamProblem } from "./streamHealth";
import { viewerSessions } from "./viewerSessions";
import { openScreenAudio } from "./voiceCodec";

interface ScreenShare {
  channelId?: string;
  phase: "idle" | "options" | "picking" | "preview" | VoiceUpdate["phase"];
  paused: boolean;
  previews?: true;
  drawing?: DrawingPipe;
  share?: number;
  hidden?: boolean;
  reconnecting?: boolean;
  sound?: "on" | "muted";
  preview?: MediaStream;
  profile?: ScreenProfile;
  source: number;
  viewers?: ReadonlyMap<string, string>;
  problem?: StreamProblem;
}

interface Selection {
  account: string;
  channelId: string;
  id: string;
  share: number;
  controller: AbortController;
  capture: AbortController;
  changing?: boolean;
  choice: ScreenChoice;
  quality?: ScreenQuality;
  announced?: ScreenProfile;
  source?: Awaited<ReturnType<typeof pickScreen>>;
  clips?: ClipSource;
  track?: MediaStreamTrack;
  audio?: Awaited<ReturnType<typeof openScreenAudio>>;
  soundFailed?: boolean;
  health: StreamHealth;
  confirmed: boolean;
  acknowledged: boolean;
  polling: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export function screenShareHidden() {
  return isAndroid && typeof navigator.mediaDevices?.getDisplayMedia !== "function";
}

export function screenShareSupported() {
  return !screenShareHidden() && isMock || (typeof navigator.mediaDevices?.getDisplayMedia === "function" && typeof VideoEncoder !== "undefined");
}

export const useScreenShare = create<ScreenShare>(() => ({ phase: "idle", paused: false, source: 0 }));
let sequence = 0;
let active: Selection | undefined;

export const disableStreamPreviews = ["voiceAndVideo", "disableStreamPreviews"] as const;

export function previewsAllowed() {
  return !setting(...disableStreamPreviews) && !hidePersonalInformation(useStreamerMode.getState());
}

export function revokeStreamPreviews() {
  if (useScreenShare.getState().previews) useScreenShare.setState({ previews: undefined });
}

function eligible({ account, channelId, track, quality }: Selection) {
  const { call } = useLiveVoice.getState();
  if (account !== getCurrentUserId() || call?.channelId !== channelId || !call.canShare || call.phase !== "connected") return false;
  if (track && (!call.canSpeak || track.readyState !== "live")) return false;
  if (quality && !allowedQuality(quality, call.screenPerks)) return false;
  const channel = getChannel(channelId);
  if (!channel || !canJoinCall(channel)) return false;
  const self = getLocalVoiceState(channel.guild_id);
  if (self?.channel_id !== channelId) return false;
  if (!channel.guild_id) return true;
  const guild = getGuild(channel.guild_id);
  if (!guild || guild.afk_channel_id === channelId || !can(Permissions.STREAM, channel)) return false;
  if (!call.stageId) return true;
  if (stageSession(channelId) !== call.stageId || stageRole(self) !== "speaker" || self.mute || self.deaf || stageAgeRestricted()) return false;
  const participants = getVoiceStatesForChannel(channelId);
  return participants.length <= (guild.max_stage_video_channel_users ?? 0) && !participants.some((v) => v.user_id !== account && v.self_stream);
}

function checkSelection() {
  const s = active;
  if (!s) return;
  if (!eligible(s)) return stopSharing();
  const live = getLocalVoiceState(getChannel(s.channelId)?.guild_id)?.self_stream;
  if (live && s.confirmed) s.acknowledged = true;
  else if (live || s.acknowledged) stopSharing();
}

on("CURRENT_VOICE_CHANGE", checkSelection);

export function setShareHidden(share: number, hidden: boolean, skip = false) {
  const s = active;
  if (!s?.confirmed || s.share !== share || !eligible(s)) return;
  if (hidden && skip) setSharePreference(s.account, "skipConfirmation", true);
  useScreenShare.setState({ hidden });
}

export function attachSharePreview(share: number, node: HTMLVideoElement) {
  const selection = active, state = useScreenShare.getState(), doc = node.ownerDocument;
  if (!selection?.confirmed || selection.share !== share || !selection.source || !selection.acknowledged ||
    state.phase !== "connected" || state.hidden || state.paused || state.reconnecting || !eligible(selection) ||
    hidePersonalInformation(useStreamerMode.getState()) || doc.hidden ||
    doc === document && useParticipantVideo.getState().pausePreviewWhenUnfocused && !doc.hasFocus()) return;
  node.muted = true;
  node.srcObject = selection.source.stream;
  const { signal } = selection.capture;
  const release = () => {
    signal.removeEventListener("abort", release);
    node.pause();
    node.srcObject = null;
  };
  signal.addEventListener("abort", release, { once: true });
  return release;
}

export function stopSharing() {
  active?.controller.abort();
}

function failed(s: Selection, error: unknown) {
  if (active !== s) return;
  stopSharing();
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "AbortError") return;
    if (error.name === "NotSupportedError") {
      showToast(s.track ? "Wailscord needs VP9 video and Opus audio to share with sound." : "Wailscord needs VP9 video to share your screen.", { kind: "error" });
      return;
    }
  }
  showToast(t("0jrNET"), { kind: "error" });
}

function linkedController(parent: AbortSignal) {
  const child = new AbortController();
  parent.addEventListener("abort", () => child.abort(parent.reason), { once: true, signal: child.signal });
  return child;
}

export function selectScreen(channelId: string) {
  const connection = streamConnection(channelId);
  const account = getCurrentUserId();
  if (active || !connection || !account) return;
  const { id, signal } = connection;
  const controller = new AbortController();
  const s: Selection = {
    account, channelId, id, controller, capture: linkedController(controller.signal), share: ++sequence, choice: "gaming", health: new StreamHealth(), confirmed: false, acknowledged: false, polling: false,
  };
  if (!eligible(s) || getLocalVoiceState(getChannel(channelId)?.guild_id)?.self_stream) return;
  active = s;
  const stores = [useLiveVoice, useVoiceStateStore, useChannelStore, useStageStore, useUserStore, useMemberStore,
    useGuildStore, useDataRestrictions, useRelationshipStore];
  const off = stores.map((store) => store.subscribe(checkSelection));
  off.push(onRouteChange(() => { if (!s.confirmed) stopSharing(); }));
  signal.addEventListener("abort", stopSharing, { once: true });
  controller.signal.addEventListener("abort", () => {
    signal.removeEventListener("abort", stopSharing);
    for (const unsubscribe of off) unsubscribe();
    clearTimeout(s.timer);
    setClipSource();
    active = undefined;
    useScreenShare.setState(useScreenShare.getInitialState(), true);
    if (s.confirmed && !signal.aborted) {
      void DiscordService.stopSharing(id, s.share).catch(() => showToast(t("0jrNET"), { kind: "error" }));
    }
  }, { once: true });
  useScreenShare.setState({ channelId, phase: "options" });
}

export function chooseScreenSource(audio: boolean, choice: ScreenChoice = "gaming", device?: CaptureDevice) {
  const s = active;
  if (!s || useScreenShare.getState().phase !== "options") return;
  const { call } = useLiveVoice.getState();
  if (!eligible(s) || (audio && !call?.canSpeak)) return stopSharing();
  s.choice = typeof choice === "string" || allowedQuality(choice, call?.screenPerks) ? choice : standardQuality;
  s.quality = typeof s.choice === "string" ? screenQuality(s.choice, call?.screenPerks) : s.choice;
  useScreenShare.setState({ phase: "picking" });
  const { signal } = s.capture;
  const fail = (error: unknown) => failed(s, error);
  void pickScreen(signal, fail, isMock, audio, s.quality, (frame) => capturePicture(s.share, frame), device).then((source) => {
    if (active !== s) return;
    s.source = source;
    if (audio) {
      s.track = source.stream.getAudioTracks().find((track) => track.readyState === "live");
      s.track?.addEventListener("ended", stopSharing, { signal });
      if (!eligible(s)) return stopSharing();
    }
    useScreenShare.setState({ phase: "preview", preview: source.stream, profile: source.profile, sound: s.track ? "on" : undefined });
  }, fail);
}

export function goLive(showPreviews = false) {
  const s = active;
  if (!s?.source || s.confirmed) return;
  if (!eligible(s)) return stopSharing();
  s.confirmed = true;
  saveScreenChoice(s.account, s.choice);
  const previews = showPreviews && previewsAllowed() ? true : undefined;
  if (previews) {
    const check = () => { if (!previewsAllowed()) revokeStreamPreviews(); };
    s.controller.signal.addEventListener("abort", useStreamerMode.subscribe(check), { once: true });
    s.controller.signal.addEventListener("abort", useUserSettingsStore.subscribe(check), { once: true });
  }
  const drawing = useLiveVoice.getState().call?.drawingAvailable ? new DrawingPipe(s.account, s.controller.signal) : undefined;
  useScreenShare.setState({ phase: "connecting", preview: undefined, previews, share: s.share, drawing });
  if (!s.track) {
    void poll(s);
    return;
  }
  void openAudio(s, s.track, s.capture.signal).then((audio) => {
    if (active !== s) return;
    s.audio = audio;
    void poll(s);
  });
}

async function openAudio(s: Selection, track: MediaStreamTrack, signal: AbortSignal) {
  function audioFailed() {
    if (active !== s || signal.aborted) return;
    s.track = s.audio = undefined;
    s.soundFailed = true;
    useScreenShare.setState({ sound: undefined });
  }
  try { return await openScreenAudio(track, signal, audioFailed, s.channelId); }
  catch { audioFailed(); }
}

export async function changeScreenQuality(quality: CustomQuality) {
  const s = active, source = s?.source;
  if (!s?.confirmed || !source || s.changing || useScreenShare.getState().phase !== "connected" ||
    !allowedQuality(quality, useLiveVoice.getState().call?.screenPerks)) return;
  s.changing = true;
  try {
    const profile = await source.changeQuality(quality);
    if (active !== s) return;
    source.profile = profile;
    s.quality = s.choice = quality;
    s.clips = undefined;
    saveScreenChoice(s.account, quality);
    useScreenShare.setState({ profile });
  } catch (error) {
    if (active !== s) return;
    console.warn("[calls] Could not change stream quality", error);
    showToast(t("0jrNET"), { kind: "error" });
  } finally { s.changing = false; }
}

export async function changeScreenSource() {
  const s = active, state = useScreenShare.getState();
  if (!s?.source || !s.confirmed || s.changing || state.phase !== "connected") return;
  const capture = linkedController(s.controller.signal), sound = !!s.track;
  let live = false;
  const fail = (error: unknown) => { if (live) failed(s, error); };
  s.changing = true;
  try {
    const source = await pickScreen(capture.signal, fail, isMock, sound, s.quality, (frame) => capturePicture(s.share, frame));
    const track = sound ? source.stream.getAudioTracks().find((entry) => entry.readyState === "live") : undefined;
    const audio = track && await openAudio(s, track, capture.signal);
    if (active !== s || !eligible(s)) return capture.abort();
    track?.addEventListener("ended", stopSharing, { signal: capture.signal });
    const previous = s.capture;
    live = true;
    Object.assign(s, { source, track, audio, capture, clips: undefined, soundFailed: !!track && !audio });
    previous.abort();
    useScreenShare.setState((current) => ({ source: current.source + 1, profile: source.profile, sound: track ? current.sound ?? "on" : undefined }));
  } catch (error) {
    capture.abort();
    if (active === s && !(error instanceof DOMException && ["NotAllowedError", "AbortError"].includes(error.name))) showToast(t("0jrNET"), { kind: "error" });
  } finally { s.changing = false; }
}

function setAudio(s: Selection, enabled: boolean) {
  if (!s.track || !s.audio || s.track.enabled === enabled) return;
  s.track.enabled = enabled;
  s.audio.setEnabled(enabled);
}

export function toggleShareControl(control: "pause" | "sound") {
  const s = active;
  if (!s?.confirmed || !s.source || (s.track && !s.audio)) return;
  const { paused, sound } = useScreenShare.getState();
  if (control === "pause") {
    useScreenShare.setState({ paused: !paused });
    if (!paused) {
      s.clips = undefined;
      setClipSource();
      s.source.setQuality(0);
    }
  } else if (sound) {
    useScreenShare.setState({ sound: sound === "on" ? "muted" : "on" });
  }
  setAudio(s, false);
  if (!s.polling) {
    clearTimeout(s.timer);
    void poll(s);
  }
}

async function poll(s: Selection, previewRequested = false) {
  if (active !== s || !s.source) return;
  const started = performance.now();
  const { paused, sound, previews, drawing } = useScreenShare.getState();
  const { profile } = s.source;
  const announce = s.announced !== profile;
  s.announced = profile;
  s.polling = true;
  try {
    const frame = paused ? undefined : s.source.drain();
    const audio = sound === "on" && !paused;
    const packets = audio && s.track?.enabled ? s.audio?.drain() : undefined;
    const thumbnail = previewRequested && previews && !paused && s.acknowledged && eligible(s) && previewsAllowed()
      ? s.source.thumbnail() : undefined;
    const { phase, quality, viewerIds, reason, reconnecting, requestPreview, drawing: ink, details } = await DiscordService.exchangeScreen(s.id, {
      share: s.share, paused, frame, audio: audio || undefined, packets, profile: announce ? profile : undefined,
      previews, thumbnail, drawing: paused ? undefined : drawing?.input(),
    });
    if (active !== s) return;
    if (phase === "ended") {
      const call = streamConnection(s.channelId);
      stopSharing();
      if (call) streamEnded(call.signal, s.channelId, reason);
      return;
    }
    if (phase === "unsupported") return failed(s, new DOMException("Unsupported codec", "NotSupportedError"));
    const state = useScreenShare.getState();
    if (phase !== state.phase || state.reconnecting !== reconnecting || viewerIds != null) {
      const viewers = phase !== "connected" ? undefined : viewerIds == null ? state.viewers : viewerSessions(s.channelId, s.account, viewerIds);
      useScreenShare.setState({ phase, reconnecting, viewers });
    }
    drawing?.update(phase === "connected" && !paused && !state.paused ? ink : undefined);
    const changed = state.paused !== paused || state.sound !== sound;
    const sending = phase === "connected" && !state.paused && !paused && quality > 0;
    s.source.setQuality(sending ? quality : 0);
    if (active !== s) return;
    if (details) s.health.details(details);
    const { offered, encoded } = s.source.takeRate();
    s.health.count(encoded, offered);
    const found = s.health.check(performance.now(), sending && useScreenShare.getState().viewers?.size ? profile.fps : undefined);
    const problem = s.soundFailed ? "sound" : found;
    if (useScreenShare.getState().problem !== problem) useScreenShare.setState({ problem });
    if (sending && s.acknowledged && !useLiveVoice.getState().call?.stageId) {
      s.clips ??= {
        account: s.account, callId: s.id, share: s.share, profile: s.source.profile,
        windowName: () => {
          if (isMock) return s.source?.mockWindow;
          const track = s.source?.stream.getVideoTracks()[0];
          return track?.readyState === "live" && track.getSettings().displaySurface === "window" ? track.label : undefined;
        },
      };
      setClipSource(s.clips);
    } else if (s.clips) {
      s.clips = undefined;
      setClipSource();
    }
    setAudio(s, sending && audio && !changed);
    if (active !== s) return;
    const interval = s.source.profile.fps === 60 ? 15 : audio ? 20 : 30;
    const period = changed ? 0 : sending ? interval : 100;
    const preview = requestPreview && phase === "connected" && !reconnecting && !paused && !state.paused;
    s.timer = setTimeout(() => { void poll(s, preview); }, Math.max(0, period - (performance.now() - started)));
  } catch (error) {
    failed(s, error);
  } finally {
    s.polling = false;
  }
}
