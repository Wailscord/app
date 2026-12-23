import { create } from "zustand";
import { ChannelType, type Channel, type SoundboardSound, type VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ClipsIcon } from "@/icons";
import { useKeybinds, type VoiceHoldAction } from "@/keybinds";
import { DiscordService, isMock } from "@/platform/native";
import type { VoiceInput, VoiceIntent, VoiceUpdate } from "@/platform/types";
import { channelPath, navigate } from "@/router";
import { activeChannelEvent, eventStage, sameEventDetails } from "@/stores/actions/eventLifecycle";
import { changeStageVoice, stageAgeRestricted } from "@/stores/actions/stage";
import { getLocalVoiceState, getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel, isPrivateChannel, useChannelStore } from "@/stores/channel";
import { subscribeAgreements } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import type { ScheduledEvent } from "@/stores/events";
import { getEmojis, getGuild, useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { isSoundDisabled, playSound } from "@/stores/notifications";
import { computePermissions } from "@/stores/permission";
import { useRelationshipStore } from "@/stores/relationship";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { needsVoiceWarning, type RestrictedPeers } from "@/stores/sharedSpaces";
import { getStage, stageRole, stageSession, useStageStore, type StageInstance } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { useVoiceVerification } from "@/stores/voiceVerification";
import { getVoiceStatesForChannel, inVoice, silenceRing, useVoiceStateStore, type IncomingRing } from "@/stores/voiceState";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { openAlert } from "@/views/menus/alert";
import { canJoinCall, voiceEntryAllowed, voiceVerification } from "./calls";
import { privateTarget, type JoinPhase, type PrivateIntent } from "./privateTarget";
import { CallVideo, type CameraRequest, type CameraStatus } from "./callVideo";
import type { PictureFocus } from "./pictureSource";
import { prepareEntrance } from "./entranceSounds.ts";
import { connectRoom, type RoomEntry } from "./living/room";
import { resetDrawingTools } from "./drawing/preferences";
import { inputChanged, toggleMute, useAudio } from "./media";
import { openVoiceAudio, type VoiceAudioIO } from "./voiceCodec";
import { CallSpeakers } from "./speaking";
import { createVoiceEffects } from "./voiceEffects";
import { currentEcho, watchVoiceEffects, type SoundEcho } from "./voiceEffectEvents";
import { needsPeerReview, peersMatch, restrictedPeers, type StageReview } from "./voicePeers";
import { updateStats, type VoiceStats } from "./voiceStats";

export interface LiveCall extends Omit<VoiceUpdate, "frames" | "details" | "video" | "clipsMayRecord"> {
  channelId: string;
  connectedAt?: number;
  stageId?: string;
  stageMuted?: boolean;
  backstage?: true;
  clipsWarning?: object;
}

interface LiveVoice {
  call: LiveCall | null;
  focus?: PictureFocus;
  talkKey: string | null;
  muteHeld: boolean;
  camera: CameraStatus;
  cameraSlow?: boolean;
  backgroundFailure?: object;
  stats?: VoiceStats;
  peerWarning?: RestrictedPeers;
}

export const useLiveVoice = create<LiveVoice>(() => ({ call: null, talkKey: null, muteHeld: false, camera: "unavailable" }));

export function useSessionMuted(state: VoiceState) {
  return useLiveVoice(({ call, muteHeld }) => state.self_mute || (muteHeld && call?.channelId === state.channel_id &&
    state.user_id === getCurrentUserId() && state.session_id === getVoiceSessionId()));
}

interface Connection {
  controller: AbortController;
  sameLogin(): boolean;
  speakers: CallSpeakers;
  video: CallVideo;
  reduceVideoAt: number;
  hold?: TalkHold;
  muteKeys?: Map<string, TalkKey>;
  io?: VoiceAudioIO;
  effects?: { controller: AbortController; player: ReturnType<typeof createVoiceEffects> };
  visuals?: AbortController;
  entrance?: ReturnType<typeof prepareEntrance>;
  id?: string;
  timer?: ReturnType<typeof setTimeout>;
  restoreRing?: () => boolean;
  privateMessage?: string;
}

let current: Connection | undefined;
let cancelSwitch: (() => void) | undefined;

function release(id: string) {
  void DiscordService.leaveVoice(id).catch(() => {
    if (!current) showToast(t("M7LDmE"), { kind: "error" });
  });
}

function detachVoice() {
  const connection = current;
  if (!connection) return;
  current = undefined;
  clearTimeout(connection.timer);
  connection.hold?.controller.abort();
  connection.effects?.controller.abort();
  connection.visuals?.abort();
  connection.controller.abort();
  resetDrawingTools();
  connection.restoreRing?.();
  useLiveVoice.setState(useLiveVoice.getInitialState(), true);
  return connection.id;
}

export function leaveVoice() {
  cancelSwitch?.();
  const id = detachVoice();
  if (id) release(id);
}

on(["LOGOUT", "READY", "CONNECTION_CLOSED"], leaveVoice);
on("AUTH_SESSION_CHANGE", () => {
  const { call } = useLiveVoice.getState();
  if (!call?.drawingAvailable) return;
  useLiveVoice.setState({ call: { ...call, drawingAvailable: undefined } });
  resetDrawingTools();
});
if (typeof window !== "undefined") window.addEventListener("pagehide", leaveVoice);

export function getCallVideo(channelId: string) {
  if (useLiveVoice.getState().call?.channelId === channelId) return current?.video;
}

export function pictureConnection(channelId: string) {
  const { call } = useLiveVoice.getState();
  if (call?.channelId === channelId && call.phase === "connected" && current?.sameLogin()) return current.id;
}

export function streamConnection(channelId: string) {
  const { call } = useLiveVoice.getState();
  if (call?.channelId !== channelId || call.phase !== "connected" || !current?.id) return;
  return { id: current.id, signal: current.controller.signal, io: current.io };
}

export function monitorCallInput(channelId: string, meter: HTMLMeterElement, signal: AbortSignal) {
  const { call } = useLiveVoice.getState();
  if (call?.channelId === channelId && call.phase === "connected") current?.io?.monitor(meter, signal);
}

function micAllowed(call: LiveCall) {
  const audio = useAudio.getState();
  return call.phase === "connected" && call.canSpeak && call.canHear && !audio.deafened &&
    !(call.stageMuted ?? audio.muted) && !useLiveVoice.getState().muteHeld;
}

function voiceInput(): VoiceInput {
  const { call, talkKey } = useLiveVoice.getState();
  if (!call || !micAllowed(call)) return "off";
  const priority = call.canPriority && current?.hold?.priority;
  if (useAudio.getState().pushToTalk) return !talkKey ? "off" : priority ? "pttPriority" : "ptt";
  return call.requiresPTT ? "off" : priority ? "activityPriority" : "activity";
}

function priorityInput(input: VoiceInput) {
  return input === "pttPriority" || input === "activityPriority";
}

function stopTalking() {
  if (!current?.hold) return;
  current.hold.controller.abort();
  current.hold = undefined;
  const { call, talkKey } = useLiveVoice.getState();
  if (!talkKey) return;
  current.speakers.mute();
  current.io?.setEnabled(false, call?.phase === "connected" && call.canHear);
  useLiveVoice.setState({ talkKey: null });
  if (call && micAllowed(call) && useAudio.getState().pushToTalk) playSound("ptt_stop");
}

type TalkKey = Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "repeat">;

interface TalkHold {
  controller: AbortController;
  keys: Map<string, { key: TalkKey; shortcut: string; priority: boolean }>;
  priority: boolean;
  delay?: ReturnType<typeof setTimeout>;
}

function keyReleased(key: TalkKey, e: KeyboardEvent) {
  return e.code === key.code || (key.ctrlKey && !e.ctrlKey) || (key.metaKey && !e.metaKey) ||
    (key.shiftKey && !e.shiftKey) || (key.altKey && !e.altKey);
}

function watchMuteKeys(connection: Connection, keys: Map<string, TalkKey>) {
  const hold = new AbortController();
  const signal = AbortSignal.any([hold.signal, connection.controller.signal]);
  function end() {
    hold.abort();
    connection.muteKeys = undefined;
    useLiveVoice.setState({ muteHeld: false });
  }
  function lostFocus() {
    if (useLiveVoice.getState().call?.stageId) muteStage();
    else useAudio.setState({ muted: true });
    end();
  }
  window.addEventListener("blur", lostFocus, { signal });
  document.addEventListener("visibilitychange", lostFocus, { signal });
  window.addEventListener("keyup", (e) => {
    if (!e.isTrusted) return;
    for (const [code, key] of keys) if (keyReleased(key, e)) keys.delete(code);
    if (keys.size) return;
    end();
    if (voiceInput() === "activity" && !isSoundDisabled("unmute")) playSound("ptt_start");
  }, { capture: true, signal });
}

export function pushToMute(key: TalkKey) {
  const { call } = useLiveVoice.getState();
  if (!current || !call || !key.code || useAudio.getState().pushToTalk) return false;
  if (!current.muteKeys) {
    const active = voiceInput() !== "off";
    stopTalking();
    current.muteKeys = new Map();
    watchMuteKeys(current, current.muteKeys);
    current.speakers.mute();
    current.io?.setEnabled(false, call.phase === "connected" && call.canHear);
    useLiveVoice.setState({ muteHeld: true });
    if (active && !isSoundDisabled("mute")) playSound("ptt_stop");
  }
  current.muteKeys.set(key.code, key);
  return true;
}

function updateTalkKeys(hold: TalkHold) {
  let active;
  for (const pressed of hold.keys.values()) {
    active = pressed;
    if (pressed.priority) break;
  }
  hold.priority = !!active?.priority;
  const { pushToTalk, releaseDelay } = useAudio.getState();
  if (!active) {
    if (pushToTalk && releaseDelay > 0) hold.delay = setTimeout(stopTalking, Math.min(releaseDelay, 2000));
    else stopTalking();
  } else if (pushToTalk && useLiveVoice.getState().talkKey !== active.shortcut) {
    useLiveVoice.setState({ talkKey: active.shortcut });
  }
}

function watchTalkKeys() {
  const hold: TalkHold = { controller: new AbortController(), keys: new Map(), priority: false };
  const { signal } = hold.controller;
  window.addEventListener("keyup", (e) => {
    const count = hold.keys.size;
    for (const [code, { key }] of hold.keys) if (keyReleased(key, e)) hold.keys.delete(code);
    if (hold.keys.size !== count) updateTalkKeys(hold);
  }, { capture: true, signal });
  window.addEventListener("blur", stopTalking, { signal });
  document.addEventListener("visibilitychange", stopTalking, { signal });
  document.addEventListener("focusin", (e) => {
    if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) stopTalking();
  }, { signal });
  const unbind = useKeybinds.subscribe(stopTalking);
  const unsubscribe = useAudio.subscribe((next, prev) => {
    if (next.deafened || next.muted !== prev.muted || inputChanged(next, prev)) stopTalking();
  });
  signal.addEventListener("abort", () => {
    clearTimeout(hold.delay);
    unsubscribe();
    unbind();
  }, { once: true });
  return hold;
}

export function holdTalkKey(action: Exclude<VoiceHoldAction, "pushToMute">, key: TalkKey, shortcut: string) {
  const { call } = useLiveVoice.getState();
  const ptt = action !== "vadPriority";
  if (!current || !call || !key.code || ptt !== useAudio.getState().pushToTalk || !micAllowed(call) || (!ptt && call.requiresPTT)) return false;
  if (key.repeat) return current.hold?.keys.get(key.code)?.shortcut === shortcut;
  const start = ptt && !current.hold;
  const hold = current.hold ??= watchTalkKeys();
  clearTimeout(hold.delay);
  hold.keys.set(key.code, { key, shortcut, priority: action !== "pushToTalk" });
  updateTalkKeys(hold);
  if (start) {
    current.io?.setEnabled(true, true);
    playSound("ptt_start");
  }
  return true;
}

function stageSpeaker(call: LiveCall) {
  if (stageSession(call.channelId) !== call.stageId || stageAgeRestricted()) return false;
  const state = getLocalVoiceState(getChannel(call.channelId)?.guild_id);
  return state?.channel_id === call.channelId && stageRole(state) === "speaker" && !state.mute && !state.deaf;
}

function muteStage() {
  const { call } = useLiveVoice.getState();
  if (!call?.stageId || call.stageMuted) return;
  stopTalking();
  current?.speakers.mute();
  current?.io?.setEnabled(false, call.canHear && call.phase === "connected");
  useLiveVoice.setState({ call: { ...call, stageMuted: true } });
}

export function returnToAudience(stage: StageInstance, state: VoiceState) {
  const update = changeStageVoice(stage, state, "return");
  const { call } = useLiveVoice.getState();
  if (call?.stageId === stage.id && state.session_id === getVoiceSessionId()) {
    muteStage();
    current?.video.stop(true);
    useLiveVoice.setState(({ call }) => ({ call: call && { ...call, canShare: false, canSpeak: false, canPriority: false } }));
  }
  return update;
}

export function toggleVoiceMute() {
  const { call } = useLiveVoice.getState();
  if (!call?.stageId) return toggleMute();
  if (!call.stageMuted) return muteStage();
  if (call.phase !== "connected" || !call.canSpeak || !stageSpeaker(call)) return;
  if (useAudio.getState().deafened) useAudio.setState({ deafened: false });
  useLiveVoice.setState({ call: { ...call, stageMuted: false } });
}

export function eventMatches(event: ScheduledEvent, channelId: string, stageId?: string) {
  const active = activeChannelEvent(channelId);
  return !!active && sameEventDetails(event, active) && active.entity_id === event.entity_id &&
    (!stageId || eventStage(active)?.id === stageId);
}

function joinAsHost(channel: Channel, stageId: string, signal: AbortSignal, event?: ScheduledEvent) {
  if (stageAgeRestricted()) return;
  const promote = () => {
    const state = getLocalVoiceState(channel.guild_id);
    if (!state) return;
    off();
    const stage = getStage(channel.id);
    if (stage?.id !== stageId || state.channel_id !== channel.id || stageRole(state) !== "audience" ||
        (event && !eventMatches(event, channel.id, stageId))) return;
    void changeStageVoice(stage, state, "host").catch((error: unknown) => {
      if (!signal.aborted) showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
    });
  };
  const off = useVoiceStateStore.subscribe(promote);
  signal.addEventListener("abort", off, { once: true });
  promote();
}

export function promoteHost(channel: Channel, stageId: string) {
  if (current && useLiveVoice.getState().call?.channelId === channel.id) joinAsHost(channel, stageId, current.controller.signal);
}

function restrictStage() {
  const { call: joined, camera } = useLiveVoice.getState();
  if (!joined?.stageId) return;
  const stageId = stageSession(joined.channelId);
  let call = joined;
  if (stageId !== call.stageId) {
    if (call.stageId !== call.channelId) return leaveVoice();
    call = { ...call, stageId, backstage: undefined };
    useLiveVoice.setState({ call });
  }
  const speaker = stageSpeaker(call);
  if (!speaker && camera !== "unavailable") current?.video.stop(true);
  if (!speaker || useAudio.getState().deafened) muteStage();
}

on("CURRENT_VOICE_CHANGE", restrictStage);

function watchStage(signal: AbortSignal) {
  for (const store of [useStageStore, useVoiceStateStore, useUserStore, useAudio]) {
    signal.addEventListener("abort", store.subscribe(restrictStage), { once: true });
  }
}

function listenForEffects(connection: Connection, call: LiveCall, listen: boolean) {
  if (call.stageId) return;
  if (!listen) {
    connection.effects?.controller.abort();
    connection.effects = undefined;
    return;
  }
  if (connection.effects) return;
  const account = getCurrentUserId();
  if (!account) return;
  const controller = new AbortController();
  const player = createVoiceEffects(call.channelId, account, controller.signal, () => {
    const active = useLiveVoice.getState().call;
    return connection === current && active?.phase === "connected" && active.canHear && getCurrentUserId() === account;
  });
  connection.effects = { controller, player };
}

export async function sendVoiceSound(call: LiveCall, sound: SoundboardSound) {
  if (!current?.id || !current.effects || useLiveVoice.getState().call !== call || !call.canSpeak || useAudio.getState().deafened) {
    throw new Error(t("RW4lJz"));
  }
  const { sound_id, guild_id, emoji_id, emoji_name } = sound;
  const emoji = emoji_id && !emoji_name ? getEmojis(guild_id).find((e) => e.id === emoji_id) : undefined;
  current.effects.player.local(sound);
  await DiscordService.sendVoiceSound(current.id, {
    sound_id, source_guild_id: guild_id === "0" ? undefined : guild_id,
    emoji_id: emoji_id ?? undefined, emoji_name: emoji_name ?? emoji?.name ?? undefined,
  });
}

export async function sendSoundboardEcho(call: LiveCall, entry: SoundEcho) {
  if (!current?.id || !current.effects || useLiveVoice.getState().call !== call || entry.channelId !== call.channelId ||
      !call.canSpeak || useAudio.getState().deafened || !currentEcho(entry)) throw new Error(t("VqNHoS"));
  current.effects.player.local(entry.sound);
  await DiscordService.sendSoundboardEcho(current.id, entry.sound.guild_id, entry.sound.sound_id);
}

const digits = (code: string, length: number) => {
  if (!new RegExp(`^\\d{${length}}$`).test(code)) throw new Error("Unexpected privacy code");
  return code.match(/\d{5}/g) ?? [];
};

export async function voicePeers(verificationId: string) {
  const connection = current;
  if (!connection?.id || useLiveVoice.getState().stats?.verificationId !== verificationId) return;
  const peers = await DiscordService.voicePeers(connection.id);
  if (current === connection) return peers;
}

export async function voicePeerCode(user: string, key: string) {
  if (!current?.id) throw new Error(t("M7LDmE"));
  return digits(await DiscordService.voicePeerCode(current.id, user, key), 45);
}

export async function streamPrivacyCode(owner: string) {
  if (!current?.id) throw new Error(t("M7LDmE"));
  return digits(await DiscordService.streamPrivacyCode(current.id, owner), 30);
}

export async function voicePrivacyCode(verificationId: string) {
  const connection = current;
  const valid = () => current === connection && useLiveVoice.getState().stats?.verificationId === verificationId;
  if (!connection?.id || !valid()) return;
  const code = await DiscordService.voicePrivacyCode(connection.id, verificationId);
  if (valid() && /^\d{30}$/.test(code)) return code.match(/\d{5}/g);
}

function announce(connection: Connection) {
  const { entrance, effects, id } = connection;
  connection.entrance = undefined;
  if (!entrance || !effects || !id) return;
  const authorized = () => current === connection && effects === connection.effects && useLiveVoice.getState().call?.canSpeak === true;
  void entrance(id, authorized, (sound) => effects.player.local(sound)).catch(() => undefined);
}

function applyUpdate(connection: Connection, update: VoiceUpdate): VoiceInput {
  const { io } = connection;
  const { phase, step, canHear, requiresPTT, frames, details } = update;
  const { call, stats } = useLiveVoice.getState();
  if (!call) return "off";
  const listen = phase === "connected" && canHear;
  listenForEffects(connection, call, listen);
  const canSpeak = update.canSpeak && (!call.stageId || (listen && stageSpeaker(call)));
  const channel = getChannel(call.channelId);
  const canPriority = listen && canSpeak && update.canPriority === true && !!channel?.guild_id;
  const audio = useAudio.getState();
  const stageMuted = call.stageId ? call.stageMuted || !canSpeak || audio.deafened : undefined;
  const reduced = !canSpeak || audio.deafened || (stageMuted ?? audio.muted) || performance.now() >= connection.reduceVideoAt;
  connection.video.update(update, !call.stageId || canSpeak, channel?.video_quality_mode, reduced);
  if (!!useLiveVoice.getState().cameraSlow !== connection.video.slow) useLiveVoice.setState({ cameraSlow: connection.video.slow });
  if (!listen || !canSpeak || stageMuted || (requiresPTT && !audio.pushToTalk)) stopTalking();
  const next = phase !== "connected" ? undefined : details ? updateStats(stats, details) : stats;
  const canShare = phase === "connected" && !!update.canShare && (!call.stageId || canSpeak);
  const screenPerks = canShare ? update.screenPerks : undefined;
  const drawingAvailable = update.drawingAvailable && phase === "connected" && !call.stageId && channel?.guild_id && connection.sameLogin() ? true : undefined;
  const mediaSessionId = phase === "connected" ? update.mediaSessionId : undefined;
  const clipsEnabled = phase === "connected" && !call.stageId && !!update.clipsEnabled;
  let { clipsWarning } = call;
  if (clipsEnabled && update.clipsMayRecord && !clipsWarning) {
    clipsWarning = {};
    showToast(t("d+41qJ"), { durationMs: 6000 }, ClipsIcon);
  }
  if (call.phase !== phase || call.step !== step || call.canSpeak !== canSpeak || call.canHear !== canHear || call.canPriority !== canPriority ||
      call.canShare !== canShare || call.screenPerks !== screenPerks || call.requiresPTT !== requiresPTT || call.stageMuted !== stageMuted ||
      call.drawingAvailable !== drawingAvailable ||
      call.mediaSessionId !== mediaSessionId || call.clipsEnabled !== clipsEnabled || call.clipsWarning !== clipsWarning) {
    const connectedAt = phase === "connected" ? call.connectedAt ?? Date.now() : undefined;
    useLiveVoice.setState({ stats: next, call: { ...call, phase, step, connectedAt, canSpeak, canHear, canPriority, canShare, screenPerks, requiresPTT, stageMuted,
      mediaSessionId, clipsEnabled, clipsWarning, drawingAvailable } });
  } else if (stats !== next) {
    useLiveVoice.setState({ stats: next });
  }
  if (phase !== "connected" || call.mediaSessionId !== mediaSessionId) {
    if (call.phase === "connected") io?.resetInputDetection();
    connection.visuals?.abort();
    connection.visuals = undefined;
  }
  if (phase === "connected" && !call.stageId && !connection.visuals) {
    connection.visuals = new AbortController();
    watchVoiceEffects(call.channelId, connection.visuals.signal);
  }
  if (phase === "connected" && connection.entrance) announce(connection);
  const input = voiceInput();
  const send = input !== "off";
  if (!listen || useAudio.getState().deafened) connection.speakers.clear();
  else if (!send) connection.speakers.mute();
  if (io) {
    io.setEnabled(send, listen);
    io.listen(listen && canSpeak && !audio.deafened && !audio.pushToTalk && (stageMuted ?? audio.muted));
    if (listen && frames) for (const frame of frames) io.play(frame);
  }
  return input;
}

function callChannel(channel: Channel, stageId?: string) {
  const latest = getChannel(channel.id);
  if (!latest || latest.guild_id !== channel.guild_id || latest.type !== channel.type ||
      (latest.type === ChannelType.PUBLIC_THREAD && latest.parent_id !== channel.parent_id) ||
      !canJoinCall(latest) || voiceVerification(latest)) return;
  if (latest.type === ChannelType.GUILD_STAGE_VOICE) {
    if (!stageId || stageSession(channel.id) !== stageId) return;
  } else if (stageId != null) return;
  return latest;
}

function canJoin(channel: Channel, stageId?: string) {
  const latest = callChannel(channel, stageId);
  if (!latest || latest.guild_id && !voiceEntryAllowed(latest.guild_id)) return false;
  const guild = getGuild(latest.guild_id);
  return !guild || !voiceChannelFull(guild, latest, getVoiceStatesForChannel(latest.id), computePermissions(latest));
}

function restricted(state: VoiceState) {
  return state.self_mute || state.self_deaf || state.mute || state.deaf || state.suppress || state.request_to_speak_timestamp != null;
}

function localVoiceState(account: string, session: string, channelId: string): VoiceState | "elsewhere" | undefined {
  let here: VoiceState | undefined;
  for (const users of useVoiceStateStore.getState().states.values()) {
    const state = users.get(account);
    if (!state) continue;
    if (here || state.channel_id !== channelId || state.session_id !== session) return "elsewhere";
    here = state;
  }
  return here;
}

function subscribeVoiceAccess(check: () => void) {
  return [
    useVoiceStateStore.subscribe(check), useUserStore.subscribe(check), useChannelStore.subscribe(check),
    useGuildStore.subscribe(check), useMemberStore.subscribe(check), useRolePreviewStore.subscribe(check), subscribeAgreements(check),
  ];
}

function watchThread(channel: Channel, account: string, session: string, signal: AbortSignal) {
  const auth = useUserStore.getState().authSession;
  let joined = false;
  const unsubscribe = subscribeVoiceAccess(() => {
    if (signal.aborted) return;
    const state = localVoiceState(account, session, channel.id);
    if (state === "elsewhere" || (joined && !state) || getCurrentUserId() !== account || getVoiceSessionId() !== session ||
        useUserStore.getState().authSession !== auth || !callChannel(channel)) return leaveVoice();
    joined ||= !!state;
  });
  signal.addEventListener("abort", () => { for (const off of unsubscribe) off(); }, { once: true });
}

function watchPeers(channelId: string, signal: AbortSignal) {
  let previous = restrictedPeers(channelId);
  const update = () => {
    if (signal.aborted) return;
    const peers = restrictedPeers(channelId);
    const before = previous;
    previous = peers;
    const { peerWarning } = useLiveVoice.getState();
    if (peerWarning) {
      for (const [id, kind] of peerWarning) if (peers.get(id) === kind) return;
      useLiveVoice.setState({ peerWarning: undefined });
    }
    for (const [id, kind] of peers) {
      if (before.get(id) === kind || !needsVoiceWarning([id])) continue;
      useLiveVoice.setState({ peerWarning: new Map([[id, kind]]) });
      return;
    }
  };
  signal.addEventListener("abort", useVoiceStateStore.subscribe(update), { once: true });
  signal.addEventListener("abort", useRelationshipStore.subscribe(update), { once: true });
}

interface VoiceMove {
  prepare(): boolean;
  accepted(): void;
}

export function switchSource() {
  const { call } = useLiveVoice.getState();
  if (!call || call.phase !== "connected" || !current?.id || !current.sameLogin()) return;
  const from = getChannel(call.channelId);
  if (!from) return;
  if (!from.guild_id) {
    const privateCall = useVoiceStateStore.getState().calls.get(from.id);
    if (!isPrivateChannel(from) || !privateCall?.message_id || privateCall.message_id !== current.privateMessage ||
        privateCall.unavailable || !canJoinCall(from)) return;
  }
  const state = getLocalVoiceState(from.guild_id);
  if (state?.channel_id !== from.id || localVoiceState(state.user_id, state.session_id, from.id) !== state) return;
  return state;
}

function moveSource(source: VoiceState) {
  const { call } = useLiveVoice.getState();
  const from = getChannel(source.channel_id);
  const guildId = from?.guild_id;
  const account = getCurrentUserId();
  const session = getVoiceSessionId();
  const connection = current;
  const state = switchSource();
  if (!connection?.id || !call || !state || !from || from.id !== call.channelId ||
      (source.guild_id != null && source.guild_id !== guildId) || !account || source.user_id !== account ||
      !session || source.session_id !== session) throw new Error(t("RW4lJz"));

  return { id: connection.id, call, from, account, session, state, privateMessage: connection.privateMessage };
}

type SwitchOptions = Pick<JoinOptions, "stageId" | "stageReview" | "event" | "silentEntrance" | "room" | "host" | "backstage"> & { background?: boolean };

export async function switchVoice(source: VoiceState, destination: Channel, options: SwitchOptions = {}): Promise<void> {
  const { stageId, event, stageReview, background } = options;
  const guildId = destination.guild_id;
  if (!guildId) throw new Error(t("RW4lJz"));
  const reviewed = restrictedPeers(destination.id);
  const valid = (phase: JoinPhase) => {
    const accessible = phase === "submitted" ? callChannel(destination, stageId) && voiceEntryAllowed(guildId) : canJoin(destination, stageId);
    return !!accessible && peersMatch(destination.id, reviewed) && !needsPeerReview(destination, stageReview) &&
      (!event || eventMatches(event, destination.id, stageId));
  };
  await transferVoice(source, destination, stageId ? "stage" : "join", options, valid);
  if (!background) navigate(channelPath(guildId, destination.id));
}

export function privateCallRequest(channel: Channel, intent: PrivateIntent, ring?: IncomingRing) {
  const account = getCurrentUserId();
  const session = getVoiceSessionId();
  const target = privateTarget(channel, intent, ring);
  if (!account || !session || !target) return;
  const sameLogin = voiceLogin(account);
  const origin = current;
  const available = () => current === origin && !cancelSwitch && sameLogin() && getVoiceSessionId() === session &&
    (origin ? switchSource()?.channel_id != null && useLiveVoice.getState().call?.channelId !== channel.id : !inVoice()) &&
    target.valid("leaving");
  if (!available()) return;
  return {
    switching: !!origin,
    available,
    connect({ camera, accepted }: Pick<JoinOptions, "camera" | "accepted"> = {}) {
      if (!available()) return;
      const options = { camera, accepted, privateTarget: target };
      if (!origin) return startVoice(channel, intent, options);
      const source = switchSource();
      if (!source) return;
      void transferVoice(source, channel, intent, options, target.valid).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : t("M7LDmE"), { kind: "error" });
      });
    },
  };
}

async function transferVoice(source: VoiceState, destination: Channel, intent: VoiceIntent, options: JoinOptions,
    valid: (phase: JoinPhase) => boolean) {
  const { stageId } = options;
  const { id, call, from, account, session, state, privateMessage } = moveSource(source);
  if (destination.id === from.id) throw new Error(t("RW4lJz"));
  const auth = useUserStore.getState().authSession;
  const timeout = 10_000;
  const deadline = performance.now() + timeout;
  let phase: JoinPhase = "leaving";
  const allowed = () => {
    const previous = privateMessage && useVoiceStateStore.getState().calls.get(from.id);
    if (previous && (previous.unavailable || previous.message_id !== privateMessage)) return false;
    return performance.now() < deadline && getCurrentUserId() === account && getVoiceSessionId() === session &&
      useUserStore.getState().authSession === auth && callChannel(from, call.stageId) && valid(phase);
  };
  if (!allowed()) throw new Error(t("RW4lJz"));
  let mute = restricted(state) || !micAllowed(call) || (call.requiresPTT && !useAudio.getState().pushToTalk) ||
    (!!call.stageId && !stageSpeaker(call));

  await new Promise<void>((resolve, reject) => {
    let released = false;
    let exited = false;
    let camera = options.camera;

    function cleanup() {
      cancelSwitch = undefined;
      clearTimeout(timer);
      for (const off of unsubscribe) off();
    }

    function cancel() {
      if (cancelSwitch !== cancel) return;
      cleanup();
      if (phase !== "leaving") detachVoice();
      reject(new Error(t(phase === "submitted" ? "M7LDmE" : "RW4lJz")));
    }

    const advance = () => {
      if (cancelSwitch !== cancel) return;
      if (!allowed()) return cancel();
      if (phase === "submitted") {
        if (localVoiceState(account, session, destination.id) === "elsewhere") cancel();
        return;
      }
      const state = localVoiceState(account, session, from.id);
      if (state === "elsewhere" || (exited && state)) return cancel();
      if (state) {
        mute ||= restricted(state);
        return;
      }
      exited = true;
      if (!released || phase !== "leaving") return;
      phase = "opening";
      if (!stageId && mute && !useAudio.getState().muted) useAudio.setState({ muted: true });
      const move: VoiceMove = {
        prepare() {
          if (!allowed()) return false;
          phase = "submitted";
          return true;
        },
        accepted() {
          cleanup();
          resolve();
        },
      };
      startVoice(destination, intent, { ...options, camera, move });
      if (!current) cancel();
    };

    const unsubscribe = subscribeVoiceAccess(advance);
    unsubscribe.push(useStageStore.subscribe(advance), useRelationshipStore.subscribe(advance));
    if (options.privateTarget?.watch) unsubscribe.push(...options.privateTarget.watch(advance));
    if (camera) unsubscribe.push(useAudio.subscribe((next, prev) => {
      if (next.videoinput !== prev.videoinput) camera = undefined;
    }));
    const timer = setTimeout(cancel, timeout);
    cancelSwitch = cancel;
    detachVoice();
    void DiscordService.leaveVoice(id).then(() => {
      released = true;
      advance();
    }, cancel);
  });
}

function voiceTarget(channel: Channel, intent: VoiceIntent, stageId?: string) {
  if (inVoice() || !canJoin(channel, stageId)) return;
  if (channel.type === ChannelType.GUILD_STAGE_VOICE) return intent === "stage" ? stageId : undefined;
  const call = useVoiceStateStore.getState().calls.get(channel.id);
  if (call?.unavailable) return;
  const expected = channel.guild_id ? "join" : call?.incoming ? "accept" : call ? "join" : "start";
  if (intent === expected || (expected === "start" && intent === "startSilent")) return call?.message_id ?? null;
}

interface JoinOptions {
  privateTarget?: ReturnType<typeof privateTarget>;
  accepted?(): void;
  room?: RoomEntry;
  silentEntrance?: boolean;
  stageId?: string;
  stageReview?: StageReview;
  move?: VoiceMove;
  camera?: CameraRequest;
  event?: ScheduledEvent;
  host?: boolean;
  backstage?: true;
}

function voiceLogin(account: string) {
  const auth = useUserStore.getState().authSession;
  return () => account === getCurrentUserId() && useUserStore.getState().authSession === auth;
}

async function prepareVoiceKey(account: string) {
  if (!useVoiceVerification.getState().persistent) return;
  try { await DiscordService.useVoiceKey(account); }
  catch { openAlert({ title: t("fJUioH"), body: t("CQLWvo") }); }
}

export async function reconnectVoice() {
  const { call } = useLiveVoice.getState();
  const channel = getChannel(call?.channelId);
  if (!current || !channel || call?.stageId) return;
  const { sameLogin } = current;
  leaveVoice();
  await new Promise<void>((resolve) => {
    const finish = () => { clearTimeout(timer); off(); resolve(); };
    const timer = setTimeout(finish, 10_000);
    const off = useVoiceStateStore.subscribe(() => { if (!inVoice()) finish(); });
    if (!inVoice()) finish();
  });
  if (current || !sameLogin()) return;
  if (isPrivateChannel(channel)) privateCallRequest(channel, "join")?.connect();
  else startVoice(channel, "join", { silentEntrance: true });
}

function mediaInput(video: CallVideo, drawing: boolean) {
  const input = video.input();
  if (!drawing || !useLiveVoice.getState().call?.drawingAvailable) return input;
  if (!input) return { camera: false, allowDrawing: true };
  input.allowDrawing = true;
  return input;
}

function pinPrivateCall(connection: Connection, channelId: string, referenceId: string | null) {
  if (referenceId) {
    connection.privateMessage = referenceId;
    return;
  }
  const off = useVoiceStateStore.subscribe(({ calls }) => {
    const message = calls.get(channelId)?.message_id;
    if (!message) return;
    connection.privateMessage = message;
    off();
  });
  connection.controller.signal.addEventListener("abort", off, { once: true });
}

function silenceIncoming(account: string, channelId: string, message: string | null) {
  const ring = useVoiceStateStore.getState().rings.find(r => r.accountId === account && r.channelId === channelId && r.messageId === message);
  if (ring) return silenceRing(ring);
}

function rejectedConnection(connection: Connection) {
  if (connection !== current) return;
  if (cancelSwitch) return cancelSwitch();
  leaveVoice();
  showToast(t("M7LDmE"), { kind: "error" });
}

type SpeechPreview = (speakers: CallSpeakers, send: boolean, priority: boolean) => void;

async function exchangeMedia(connection: Connection, id: string, preview: SpeechPreview | undefined, fail: () => void) {
  const { io, speakers, video } = connection;
  const started = performance.now();
  const audio = useAudio.getState();
  const muted = useLiveVoice.getState().call?.stageMuted ?? audio.muted;
  const input = voiceInput();
  const packets = io && input !== "off" ? io.drain() : [];
  if (packets.length) {
    speakers.sent(priorityInput(input));
    connection.reduceVideoAt = started + 15_000;
  }
  const update = await DiscordService.exchangeVoice(id, muted, audio.deafened, input, packets, mediaInput(video, audio.streamDrawingEnabled));
  if (connection !== current) return;
  const next = applyUpdate(connection, update);
  if (preview && update.phase === "connected" && update.canHear) preview(speakers, next !== "off", priorityInput(next));
  const period = (io || video.preview) && update.phase === "connected" ? 20 : 100;
  connection.timer = setTimeout(() => { void exchangeMedia(connection, id, preview, fail).catch(fail); }, Math.max(0, period - (performance.now() - started)));
}

export function startVoice(channel: Channel, intent: VoiceIntent, options: JoinOptions = {}) {
  const { stageId, stageReview, move, camera, event, host, silentEntrance, backstage } = options;
  if (!move) cancelSwitch?.();
  const account = getCurrentUserId();
  if (!account || current) return;
  const threadSession = channel.type === ChannelType.PUBLIC_THREAD ? getVoiceSessionId() : undefined;
  if (channel.type === ChannelType.PUBLIC_THREAD && !threadSession) return;
  const channelId = channel.id;
  const referenceId = voiceTarget(channel, intent, stageId);
  if (referenceId === undefined || (event && !eventMatches(event, channelId, stageId))) return;
  const reviewed = channel.guild_id ? restrictedPeers(channelId) : undefined;
  if (reviewed?.size && needsPeerReview(channel, stageReview)) return;
  const sameLogin = voiceLogin(account);
  const restoreRing = intent === "accept" ? silenceIncoming(account, channelId, referenceId) : undefined;
  if (intent === "accept" && !restoreRing) return;
  const controller = new AbortController();
  const speakers = new CallSpeakers(channel, account, controller.signal);
  const requestCamera = stageId ? undefined : camera;
  const video = new CallVideo(controller.signal, requestCamera, (camera, backgroundFailed) => {
    useLiveVoice.setState({ camera, cameraSlow: false, backgroundFailure: backgroundFailed ? {} : undefined });
  });
  const connection: Connection = { controller, speakers, restoreRing, video, reduceVideoAt: performance.now() + 15_000, sameLogin };
  if (!silentEntrance && intent === "join") connection.entrance = prepareEntrance(channel, controller.signal);
  current = connection;
  useLiveVoice.setState({ camera: requestCamera ? "pending" : "unavailable", call: {
    channelId, phase: "connecting", canSpeak: !stageId, canHear: true, requiresPTT: false,
    stageId, stageMuted: stageId ? true : undefined, backstage,
  } });
  if (stageId) watchStage(connection.controller.signal);
  if (threadSession) watchThread(channel, account, threadSession, controller.signal);

  const fail = () => rejectedConnection(connection);

  const connect = async () => {
    const preview = isMock ? (await import("@/platform/mock/voice")).previewSpeech : undefined;
    const io = isMock ? undefined : await openVoiceAudio(controller.signal, fail, channelId, stageId ? muteStage : undefined, speakers);
    if (connection !== current) return;
    connection.io = io;
    if (!sameLogin() || voiceTarget(channel, intent, stageId) !== referenceId ||
        (reviewed && (!peersMatch(channelId, reviewed) || needsPeerReview(channel, stageReview))) ||
        (event && !eventMatches(event, channelId, stageId)) ||
        (move ? !move.prepare() : options.privateTarget && !options.privateTarget.valid("opening"))) return leaveVoice();
    watchPeers(channelId, controller.signal);
    await prepareVoiceKey(account);
    if (connection !== current) return;
    const { muted, deafened, packetPriority } = useAudio.getState();
    if (packetPriority) await DiscordService.setVoicePriority(true);
    if (connection !== current) return;
    if (isPrivateChannel(channel)) pinPrivateCall(connection, channelId, referenceId);
    const id = await DiscordService.joinVoice(account, channelId, intent, referenceId, !!stageId || muted, deafened);
    if (connection !== current) return release(id);
    if (!sameLogin() || (options.privateTarget && !options.privateTarget.valid("submitted")) ||
        (event && !eventMatches(event, channelId, stageId))) {
      leaveVoice();
      return release(id);
    }
    connection.id = id;
    if (channel.type === ChannelType.GUILD_VOICE && sameLogin()) connectRoom(channel, controller.signal, options.room);
    if (host && stageId) joinAsHost(channel, stageId, controller.signal, event);
    if (event && !move) navigate(channelPath(event.guild_id, channelId));
    move?.accepted();
    options.accepted?.();
    await exchangeMedia(connection, id, preview, fail);
  };
  void connect().catch(fail);
}
