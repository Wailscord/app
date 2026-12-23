import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { useKeybinds } from "@/keybinds";
import { AppService, DiscordService } from "@/platform/native";
import type { ScreenProfile, ScreenQuality, VoiceUpdate } from "@/platform/types";
import { getPath, navigate } from "@/router";
import { emit, getChannel, OUTGOING_RING_SOUND, RING_SOUND, setNotificationSettings, useVoiceStateStore } from "@/stores";
import { GAME_INVITES } from "@/stores/forum";
import { updateUserSettings } from "@/stores/actions/misc";
import { getGuildSounds, watchPickerSounds } from "@/stores/soundboard";
import { soundURL } from "@/stores/notifications";
import { useUserStore } from "@/stores/user";
import { mergeSettingsLocal } from "@/stores/userSettings";
import { dispatch } from "@/stores/dispatcher";
import { murmurhash3 } from "@/utils/murmurhash";
import { E } from "@/platform/mock/fixtures/emoji";
import { currentEcho, subscribeVoiceEffects, useEchoes } from "./voiceEffectEvents";
import { setEntranceSound } from "./entranceSounds.ts";
import { loadApplication } from "@/stores/applications";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { idFromTimestamp } from "@/utils/snowflake";
import { streamRequestAction } from "./AskToStream";
import { streamDenial } from "./StreamRequest";
import { acknowledgeVoicePeers, needsVoiceWarning } from "@/stores/sharedSpaces";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { Permissions } from "@/utils/permissions";
import { useClipCapture } from "@/views/clips/capture";
import { getCallVideo, holdTalkKey, leaveVoice, pictureConnection, privateCallRequest, pushToMute, returnToAudience, sendSoundboardEcho, sendVoiceSound, startVoice, switchVoice, toggleVoiceMute, useLiveVoice, voicePrivacyCode } from "./liveVoice";
import { openCamera, pickScreen } from "./cameraCodec";
import { cameraRequest } from "./callVideo";
import { filteredCamera } from "./background/filter";
import { applyBackground } from "./background/preference";
import { callRegionAction } from "./callRegion";
import { attachSharePreview, changeScreenQuality, chooseScreenSource, goLive, selectScreen, setShareHidden, stopSharing, toggleShareControl, useScreenShare } from "./shareScreen";
import { lastScreenChoice, screenQuality, ScreenPerk } from "./screenQuality";
import { setInputProfile, setPushToTalk, useAudio } from "./media";
import { isolateMicTest } from "./micTest";
import { isSpeaking } from "./speaking";
import { watchVoiceAlerts } from "./voiceAlerts";
import { canJoinCall } from "./calls";
import { runCallShortcut } from "./callShortcuts";
import { activeRoom, changeObject, createNote, roomGrid, updateRoom, visitRoom } from "./living/room";
import { growth, readObjects } from "./living/objects";
import { changeRoomView, useRoomView } from "./living/layout";
import { gameThreadVoice } from "./threadVoice";
import { voiceDestination, voiceDestinations, voiceJoinRequest, voiceShortcut } from "./voiceTargets";
import { useStreamFeedback } from "./streamFeedback";
import { attachStream, setStreamVolume, stopWatching, toggleStreamMute, useWatching, watchStream } from "./watchStream";
import { openScreenAudio, openVoiceAudio } from "./voiceCodec";

vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));
vi.mock("@/platform/native", () => ({
  isMock: false,
  proxied: (url: string) => url,
  AppService: { setLocation: vi.fn(), askToStream: vi.fn() },
  DiscordService: {
    request: vi.fn(), joinVoice: vi.fn(), exchangeVoice: vi.fn(), leaveVoice: vi.fn(), sendVoiceSound: vi.fn(),
    voicePrivacyCode: vi.fn(), exchangeStream: vi.fn(), stopWatching: vi.fn(),
    gatewaySend: vi.fn(), playEntranceSound: vi.fn(), sendSoundboardEcho: vi.fn(), updateUserSettings: vi.fn(),
    exchangeScreen: vi.fn(), stopSharing: vi.fn(),
  },
}));
vi.mock("./voiceCodec", () => ({ openScreenAudio: vi.fn(), openVoiceAudio: vi.fn() }));
vi.mock("./cameraCodec", () => ({ openCamera: vi.fn(), pickScreen: vi.fn() }));
vi.mock("./background/filter", () => ({ filteredCamera: vi.fn() }));

const io = {
  setEnabled: vi.fn(), listen: vi.fn(), resetInputDetection: vi.fn(), monitor: vi.fn(), drain: vi.fn(() => [] as string[]), play: vi.fn(),
  playStream: vi.fn(), setStreamGain: vi.fn(), stopStream: vi.fn(),
};
const join = vi.mocked(DiscordService.joinVoice);
const exchange = vi.mocked(DiscordService.exchangeVoice);
const leave = vi.mocked(DiscordService.leaveVoice);
const ring = { channel_id: "10", message_id: "20", region: "eu", ringing: ["1"] };
const frame = { userId: "2", timestamp: 960, opus: "AQI=" };
const connected: VoiceUpdate = { phase: "connected", canSpeak: true, canHear: true, requiresPTT: false, frames: [frame] };
const active = () => useLiveVoice.getState().call;

function dm() {
  const channel = getChannel("10");
  if (!channel) throw new Error("Missing DM");
  return channel;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", undefined);
  vi.mocked(openVoiceAudio).mockResolvedValue(io);
  join.mockResolvedValue("active");
  exchange.mockResolvedValue(connected);
  leave.mockResolvedValue(undefined);
  vi.mocked(AppService.setLocation).mockResolvedValue(undefined);
  emit("READY", { session_id: "here", user: { id: "1" }, users: [{ id: "2" }], guilds: [],
    private_channels: [{ id: "10", type: ChannelType.DM, recipient_ids: ["2"] }] });
});

afterEach(() => {
  navigate("/channels/@me");
  emit("LOGOUT", null);
  useAudio.setState(useAudio.getInitialState());
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function regionCall(type: ChannelType = ChannelType.DM) {
  emit("READY", { session_id: "here", auth_session_id_hash: "account", user: { id: "1" }, users: [{ id: "2" }, { id: "3" }],
    guilds: [], private_channels: [{ id: "10", type, recipient_ids: ["2"] }] });
  emit("CALL_CREATE", ring);
  startVoice(dm(), "accept");
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "1", session_id: "here" });
  const change = callRegionAction("10");
  if (!change) throw new Error("Missing call region control");
  return change;
}

test("a floating call does not cross a login rotation or outlive its original room", async () => {
  await regionCall();
  expect(pictureConnection("10")).toBe("active");
  expect(pictureConnection("11")).toBeUndefined();
  useLiveVoice.setState({ focus: { user_id: "2", session_id: "voice", stream: false } });
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  expect(pictureConnection("10")).toBeUndefined();
  leaveVoice();
  expect(useLiveVoice.getState().focus).toBeUndefined();
  expect(openCamera).not.toHaveBeenCalled();
  expect(pickScreen).not.toHaveBeenCalled();
});

test.each([[false, false], [true, false], [false, true], [true, true]])(
  "a mic test stops loopback before restoring call privacy (mute %s, deaf %s)", async (muted, deafened) => {
    useAudio.setState({ muted, deafened });
    await regionCall();
    const test = new AbortController();
    const preview = isolateMicTest(test.signal, () => test.abort());
    const released: boolean[] = [];
    preview.addEventListener("abort", () => released.push(useAudio.getState().deafened));
    expect(useAudio.getState()).toMatchObject({ muted, deafened: true });
    await vi.advanceTimersByTimeAsync(20);
    expect(exchange).toHaveBeenLastCalledWith("active", muted, true, "off", [], null);
    expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
    test.abort();
    expect(released).toEqual([true]);
    expect(useAudio.getState()).toMatchObject({ muted, deafened });
    await vi.advanceTimersByTimeAsync(20);
    expect(exchange).toHaveBeenLastCalledWith("active", muted, deafened, muted || deafened ? "off" : "activity", [], null);
  },
);

test.each(["mute", "undeafen", "switch", "leave", "login", "share"])(
  "retires a private test on %s and never unmutes a changed account", async reason => {
    await regionCall();
    const test = new AbortController();
    const preview = isolateMicTest(test.signal, () => test.abort());
    switch (reason) {
      case "mute": useAudio.setState({ muted: true }); break;
      case "undeafen": useAudio.setState({ deafened: false }); break;
      case "switch": useAudio.setState({ audioinput: "usb" }); break;
      case "leave": leaveVoice(); break;
      case "login": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" }); break;
      case "share": useScreenShare.setState({ sound: "on" }); break;
    }
    expect(preview.aborted).toBe(true);
    expect(useAudio.getState()).toMatchObject({ muted: reason === "mute", deafened: reason === "login" });
    if (reason === "share") {
      expect(() => isolateMicTest(new AbortController().signal, vi.fn())).toThrow(/stream audio/);
      useScreenShare.setState({ sound: undefined });
    }
  },
);

test("joining a call stops a standalone mic test without changing my voice preferences", async () => {
  const test = new AbortController();
  const preview = isolateMicTest(test.signal, () => test.abort());
  expect(useAudio.getState().deafened).toBe(false);
  startVoice(dm(), "start");
  expect(preview.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(join).toHaveBeenCalledWith("1", "10", "start", null, false, false);
});

test("a private region choice waits for CALL_UPDATE and never echoes request errors", async () => {
  const change = await regionCall();
  const request = vi.mocked(DiscordService.request).mockResolvedValueOnce({ status: 204, body: null })
    .mockResolvedValueOnce({ status: 403, body: { message: "private error" } });
  const call = () => useVoiceStateStore.getState().calls.get("10");
  await change("singapore");
  expect(request).toHaveBeenCalledWith("PATCH", "/channels/10/call", null, { region: "singapore" });
  expect(call()?.region).toBe("eu");
  expect(call()?.region_updated).toBeUndefined();
  emit("CALL_UPDATE", { channel_id: "10", region: "singapore" });
  await change("frankfurt");
  expect(showToast).toHaveBeenCalledWith("Failed to Save Changes", { kind: "error" });
  expect(call()).toMatchObject({ region: "singapore", region_updated: true });
});

test.each(["replacement", "leave", "device", "reauth", "roster", "managed", "blocked", "unavailable"])("stale private call menu after %s cannot switch regions", async (reason) => {
  const change = await regionCall(reason === "roster" || reason === "managed" ? ChannelType.GROUP_DM : ChannelType.DM);
  switch (reason) {
    case "replacement":
      emit("CALL_UPDATE", { channel_id: "10", message_id: "30" });
      emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "1", session_id: "here" });
      break;
    case "leave": leaveVoice(); break;
    case "device": emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "1", session_id: "elsewhere" }); break;
    case "reauth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" }); break;
    case "roster": emit("CHANNEL_UPDATE", { ...dm(), recipient_ids: ["3"] }); break;
    case "managed": emit("CHANNEL_UPDATE", { ...dm(), application_id: "99" }); break;
    case "blocked": emit("RELATIONSHIP_ADD", { type: 2, id: "2", user_id: "2" }); break;
    case "unavailable": emit("CALL_DELETE", { channel_id: "10", unavailable: true }); break;
  }
  await change("singapore");
  expect(DiscordService.request).not.toHaveBeenCalled();
});

test("a quiet call never answers a ring or falls back to ringing on start", async () => {
  emit("CALL_CREATE", ring);
  startVoice(dm(), "startSilent");
  expect(active()).toBeNull();
  emit("CALL_DELETE", { channel_id: "10" });
  startVoice(dm(), "startSilent");
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls).toEqual([["1", "10", "startSilent", null, false, false]]);
});

test("no device activation before encryption, server suppression keeps only playback", async () => {
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  startVoice(dm(), "start");
  startVoice(dm(), "start");
  expect(active()?.phase).toBe("connecting");
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls).toEqual([["1", "10", "start", null, false, false]]);
  expect(active()?.phase).toBe("securing");
  expect(io.setEnabled.mock.calls).toEqual([[false, false]]);
  expect(io.play).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  expect(io.play).toHaveBeenCalledWith(frame);
  expect(active()).not.toHaveProperty("frames");
  io.drain.mockReturnValueOnce(["BAU="]);
  exchange.mockResolvedValueOnce({ ...connected, canSpeak: false });
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", ["BAU="], null);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(active()?.canSpeak).toBe(false);
  useAudio.setState({ deafened: true });
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, true, "off", [], null);
  leaveVoice();
  expect(vi.mocked(openVoiceAudio).mock.calls[0][0].aborted).toBe(true);
  expect(leave.mock.calls).toEqual([["active"]]);
});

const withVideo: VoiceUpdate = { ...connected, video: { available: true, quality: 100 } };

test("a video call waits for encryption and needs fresh consent after permission loss or a device change", async () => {
  const picture = { key: true, timestamp: 90000, data: "AQI=" };
  const camera = { stream: new EventTarget() as MediaStream, drain: () => picture, setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  const open = vi.mocked(openCamera).mockResolvedValue(camera);
  exchange.mockResolvedValueOnce({ ...withVideo, phase: "securing" }).mockResolvedValue(withVideo);
  startVoice(dm(), "start", { camera: cameraRequest() });
  await vi.advanceTimersByTimeAsync(0);
  expect(open).not.toHaveBeenCalled();
  expect(useLiveVoice.getState().camera).toBe("pending");
  await vi.advanceTimersByTimeAsync(100);
  expect(getCallVideo("10")?.preview).toBe(camera.stream);
  expect(getCallVideo("11")).toBeUndefined();
  expect(active()).not.toHaveProperty("video");
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange.mock.calls.at(-1)?.[5]).toMatchObject({ camera: true, frame: picture });
  exchange.mockResolvedValueOnce({ ...connected, video: { available: false, quality: 0 } });
  await vi.advanceTimersByTimeAsync(20);
  expect(open.mock.calls[0][0].aborted).toBe(true);
  expect(useLiveVoice.getState().camera).toBe("unavailable");
  await vi.advanceTimersByTimeAsync(60);
  expect(exchange.mock.calls.at(-1)?.[5]).toBeNull();
  expect(open).toHaveBeenCalledOnce();
  getCallVideo("10")?.toggle();
  await vi.advanceTimersByTimeAsync(20);
  useAudio.setState({ videoinput: "other" });
  expect(open.mock.calls[1][0].aborted).toBe(true);
  expect(useLiveVoice.getState().camera).toBe("off");
  await vi.advanceTimersByTimeAsync(60);
  expect(open).toHaveBeenCalledTimes(2);
  expect(exchange.mock.calls.at(-1)?.[5]).toBeNull();
  expect(active()?.phase).toBe("connected");
});

test("a remote setting cannot change a live camera or suppress a local change to the same preset", async () => {
  const open = vi.mocked(openCamera).mockResolvedValue({ stream: new EventTarget() as MediaStream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) });
  exchange.mockResolvedValue(withVideo);
  startVoice(dm(), "start", { camera: cameraRequest() });
  await vi.advanceTimersByTimeAsync(0);
  mergeSettingsLocal({ voiceAndVideo: { presetOption: 0 } });
  expect(open.mock.calls[0][0].aborted).toBe(false);
  applyBackground(0);
  expect(open.mock.calls[0][0].aborted).toBe(true);
  expect(open.mock.calls[1][3]).toBeTypeOf("function");
  applyBackground(0);
  expect(open).toHaveBeenCalledTimes(2);
});

test("changing a background retires the old encoder and reauthentication ends filtered video", async () => {
  const before = { stream: new EventTarget() as MediaStream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  const after = { ...before, stream: new EventTarget() as MediaStream };
  const open = vi.mocked(openCamera).mockResolvedValueOnce(before).mockResolvedValueOnce(after);
  exchange.mockResolvedValue(withVideo);
  startVoice(dm(), "start", { camera: cameraRequest() });
  await vi.advanceTimersByTimeAsync(0);
  const video = getCallVideo("10");
  expect(video?.preview).toBe(before.stream);
  expect(open.mock.calls[0][3]).toBeUndefined();
  applyBackground(0);
  expect(open.mock.calls[0][0].aborted).toBe(true);
  expect(video?.preview).toBeUndefined();
  expect(video?.input()?.frame).toBeUndefined();
  await vi.advanceTimersByTimeAsync(20);
  expect(open.mock.calls[1][3]).toBeTypeOf("function");
  expect(video?.preview).toBe(after.stream);
  mergeSettingsLocal({ voiceAndVideo: { presetOption: null } });
  expect(video?.preview).toBe(after.stream);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "another" });
  expect(video?.preview).toBeUndefined();
  expect(open.mock.calls[1][0].aborted).toBe(true);
  expect(active()?.phase).toBe("connected");
});

test("only live filter errors warn about the background, and a retry cannot leak unfiltered video", async () => {
  const raw = new EventTarget() as MediaStream;
  const filtered = new EventTarget() as MediaStream;
  const open = vi.mocked(openCamera).mockImplementation(async (signal, _failed, _source, transform) => {
    const stream = transform ? await transform(raw, signal) : raw;
    return { stream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  });
  const filter = vi.mocked(filteredCamera).mockRejectedValueOnce(new Error("Broken background")).mockResolvedValue(filtered);
  exchange.mockResolvedValue(withVideo);
  applyBackground(0);
  startVoice(dm(), "start", { camera: cameraRequest() });
  const video = getCallVideo("10");
  if (!video) throw new Error("Missing DM video");
  async function settle() {
    await vi.advanceTimersByTimeAsync(20);
    await vi.dynamicImportSettled();
  }
  await settle();
  const first = useLiveVoice.getState().backgroundFailure;
  expect(first).toBeDefined();
  expect(useLiveVoice.getState().camera).toBe("off");
  expect(video.input()).toBeNull();
  expect(exchange.mock.calls.every(([, , , , , input]) => !input?.camera)).toBe(true);
  expect(open.mock.calls[0][0].aborted).toBe(true);
  video.toggle();
  await settle();
  expect(video.preview).toBe(filtered);
  expect(useLiveVoice.getState().backgroundFailure).toBeUndefined();
  filter.mock.calls[0][3]();
  expect(video.preview).toBe(filtered);
  filter.mock.calls[1][3]();
  expect(video.input()).toBeNull();
  expect(useLiveVoice.getState().backgroundFailure).toBeDefined();
  expect(useLiveVoice.getState().backgroundFailure).not.toBe(first);
  open.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  video.toggle();
  await settle();
  expect(useLiveVoice.getState().backgroundFailure).toBeUndefined();
  expect(showToast).not.toHaveBeenCalled();
  expect(video.preview).toBeUndefined();
  expect(exchange.mock.calls.at(-1)?.[5]).toBeNull();
});

test("a cancelled camera request cannot start sharing in a later voice call", async () => {
  const late = { stream: new EventTarget() as MediaStream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  const open = vi.mocked(openCamera).mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(late), 25)));
  exchange.mockResolvedValue(withVideo);
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  expect(open).not.toHaveBeenCalled();
  getCallVideo("10")?.toggle();
  leaveVoice();
  expect(open.mock.calls[0][0].aborted).toBe(true);
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(40);
  expect(useLiveVoice.getState().camera).toBe("off");
  expect(getCallVideo("10")?.preview).toBeUndefined();
  expect(exchange.mock.calls.at(-1)?.[5]).toBeNull();
});

test("only outgoing voice opens the local ring and losing the mic closes it immediately", async () => {
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { user_id: "1", channel_id: "10", session_id: "here" });
  expect(isSpeaking("1")).toBe(false);
  const transmit = async () => {
    io.drain.mockReturnValueOnce(["AQI="]);
    await vi.advanceTimersByTimeAsync(20);
    expect(isSpeaking("1", "10")).toBe(true);
    expect(isSpeaking("1", "11")).toBe(false);
  };
  await transmit();
  await vi.advanceTimersByTimeAsync(140);
  await transmit();
  await vi.advanceTimersByTimeAsync(100);
  expect(isSpeaking("1")).toBe(true);
  await vi.advanceTimersByTimeAsync(120);
  expect(isSpeaking("1")).toBe(false);
  await transmit();
  toggleVoiceMute();
  expect(isSpeaking("1")).toBe(false);
  toggleVoiceMute();
  await transmit();
  exchange.mockResolvedValueOnce({ ...connected, canSpeak: false });
  await vi.advanceTimersByTimeAsync(20);
  expect(isSpeaking("1")).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  await transmit();
  emit("CONNECTION_CLOSED", null);
  expect(isSpeaking("1")).toBe(false);
});

test("Clips status follows peers, but recording warnings require consent and appear once per call", async () => {
  const clips = { ...connected, clipsEnabled: true, clipsMayRecord: true };
  exchange.mockResolvedValue({ ...clips, clipsMayRecord: false });
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  expect(active()?.clipsEnabled).toBe(true);
  expect(showToast).not.toHaveBeenCalled();
  exchange.mockResolvedValue(clips);
  await vi.advanceTimersByTimeAsync(100);
  const warning = active()?.clipsWarning;
  expect(warning).toBeDefined();
  expect(vi.mocked(showToast).mock.calls[0]?.[0]).toMatch(/voice may be recorded/i);
  exchange.mockResolvedValue(connected);
  await vi.advanceTimersByTimeAsync(20);
  expect(active()?.clipsEnabled).toBe(false);
  exchange.mockResolvedValue(clips);
  await vi.advanceTimersByTimeAsync(40);
  expect(active()?.clipsEnabled).toBe(true);
  expect(active()?.clipsWarning).toBe(warning);
  expect(showToast).toHaveBeenCalledTimes(1);
  leaveVoice();
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  expect(active()?.clipsWarning).not.toBe(warning);
  expect(showToast).toHaveBeenCalledTimes(2);
});

test("verification digits are fetched on demand and don't survive a rekey or leave", async () => {
  const stats = () => useLiveVoice.getState().stats;
  const read = vi.mocked(DiscordService.voicePrivacyCode);
  const digits = "000011234523456345674567856789";
  const first = { verificationId: "first", pingMs: 42, lossPercent: 0 };
  exchange.mockResolvedValueOnce({ ...connected, details: first });
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  const call = active();
  exchange.mockResolvedValueOnce({ ...connected, details: { ...first, pingMs: 290 } });
  await vi.advanceTimersByTimeAsync(20);
  expect(active()).toBe(call);
  expect(stats()?.pings.map((p) => p.value)).toEqual([42, 290]);
  expect(await voicePrivacyCode("foreign")).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(digits);
  expect(await voicePrivacyCode("first")).toEqual(["00001", "12345", "23456", "34567", "45678", "56789"]);
  expect(read).toHaveBeenCalledWith("active", "first");
  expect(JSON.stringify(useLiveVoice.getState())).not.toContain(digits);
  read.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(digits), 25)));
  const result = voicePrivacyCode("first");
  exchange.mockResolvedValueOnce({ ...connected, details: { verificationId: "second" } });
  await vi.advanceTimersByTimeAsync(25);
  expect(await result).toBeUndefined();
  expect(stats()?.verificationId).toBe("second");
  expect(stats()?.pings.at(-1)?.value).toBe(290);
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  await vi.advanceTimersByTimeAsync(20);
  expect(stats()).toBeUndefined();
  expect(await voicePrivacyCode("second")).toBeUndefined();
  exchange.mockResolvedValueOnce({ ...connected, details: { verificationId: "new", reset: true, pingMs: 11 } });
  await vi.advanceTimersByTimeAsync(100);
  expect(stats()?.pings.map((p) => p.value)).toEqual([11]);
  read.mockResolvedValueOnce(digits);
  const pending = voicePrivacyCode("new");
  leaveVoice();
  expect(stats()).toBeUndefined();
  expect(await pending).toBeUndefined();
});

test("a previous picker cannot play into a reconnected call or send during a rekey", async () => {
  const sound = { guild_id: "0", sound_id: "2", name: "Chime", volume: 0 };
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  const old = active();
  if (!old) throw new Error("Missing call");
  await sendVoiceSound(old, sound);
  leaveVoice();
  join.mockResolvedValue("new");
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  const securing = active();
  if (!securing) throw new Error("Missing reconnect");
  await expect(sendVoiceSound(securing, sound)).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(100);
  await expect(sendVoiceSound(old, sound)).rejects.toThrow();
  const next = active();
  if (!next) throw new Error("Missing new call");
  await sendVoiceSound(next, { ...sound, guild_id: "4", emoji_name: "custom", emoji_id: "5" });
  expect(vi.mocked(DiscordService.sendVoiceSound).mock.calls).toEqual([
    ["active", { sound_id: "2" }],
    ["new", { sound_id: "2", source_guild_id: "4", emoji_name: "custom", emoji_id: "5" }],
  ]);
});

function talkKeys() {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  const key = { code: "KeyJ", ctrlKey: true, shiftKey: false, metaKey: false, altKey: false, repeat: false };
  return {
    press: (action: Parameters<typeof holdTalkKey>[0] = "pushToTalk", letter = "J", repeat = false) =>
      holdTalkKey(action, { ...key, code: `Key${letter}`, repeat }, `ctrl+${letter}`),
    mute: (code = key.code) => pushToMute({ ...key, code }),
    release(code = key.code, ctrlKey = true) {
      const event = Object.assign(new Event("keyup"), { code, ctrlKey });
      window.dispatchEvent(Object.defineProperty(event, "isTrusted", { value: true }));
    },
  };
}

test("overlapping talk keys change priority without restarting capture and only the last release starts the delay", async () => {
  const { press, release } = talkKeys();
  useAudio.setState({ pushToTalk: true, releaseDelay: 50 });
  exchange.mockResolvedValue({ ...connected, canPriority: true });
  await guildCall();
  expect(press("vadPriority")).toBe(false);
  press();
  io.setEnabled.mockClear();
  press("pushToTalkPriority", "K");
  expect(io.setEnabled).not.toHaveBeenCalled();
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "pttPriority", ["AQI="], null);
  release("KeyK");
  expect(useLiveVoice.getState().talkKey).toBe("ctrl+J");
  await vi.advanceTimersByTimeAsync(60);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", [], null);
  press("pushToTalkPriority", "K");
  release("KeyJ");
  await vi.advanceTimersByTimeAsync(60);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "pttPriority", [], null);
  release("KeyK");
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", [], null);
  await vi.advanceTimersByTimeAsync(40);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
});

test("priority talk falls back to normal speech without permission, after revocation and in DMs", async () => {
  const { press, release } = talkKeys();
  useAudio.setState({ pushToTalk: true, releaseDelay: 0 });
  await guildCall();
  expect(press("pushToTalkPriority")).toBe(true);
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", ["AQI="], null);
  exchange.mockResolvedValue({ ...connected, canPriority: true });
  await vi.advanceTimersByTimeAsync(40);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "pttPriority", [], null);
  exchange.mockResolvedValue(connected);
  await vi.advanceTimersByTimeAsync(40);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", [], null);
  release();
  leaveVoice();
  emit("VOICE_STATE_UPDATE", { guild_id: "100", user_id: "1", session_id: "here", channel_id: null });
  exchange.mockResolvedValue({ ...connected, canPriority: true });
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  expect(press("pushToTalkPriority")).toBe(true);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", [], null);
});

test("activity priority leaves silence alone, follows held chords and yields to Push to Mute", async () => {
  const { press, release, mute } = talkKeys();
  exchange.mockResolvedValue({ ...connected, canPriority: true });
  await guildCall();
  expect(press("pushToTalkPriority")).toBe(false);
  io.setEnabled.mockClear();
  expect(press("vadPriority")).toBe(true);
  expect(io.setEnabled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(20);
  expect(isSpeaking("1")).toBe(false);
  press("vadPriority", "K");
  release("KeyJ");
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activityPriority", ["AQI="], null);
  expect(isSpeaking("1")).toBe(true);
  release("KeyK");
  expect(isSpeaking("1")).toBe(true);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", [], null);
  press("vadPriority");
  mute("KeyM");
  expect(isSpeaking("1")).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  release("KeyM");
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", [], null);
});

test("a voice gate or mode change drops priority and repeats cannot resume a cancelled hold", async () => {
  const { press } = talkKeys();
  const allowed = { ...connected, canPriority: true };
  exchange.mockResolvedValue(allowed);
  await guildCall();
  press("vadPriority");
  exchange.mockResolvedValueOnce({ ...allowed, requiresPTT: true });
  await vi.advanceTimersByTimeAsync(20);
  expect(press("vadPriority")).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", [], null);
  press("vadPriority");
  setPushToTalk(true);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  press("pushToTalkPriority", "K");
  press();
  window.dispatchEvent(new Event("blur"));
  expect(press("pushToTalkPriority", "K", true)).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
});

test("Push to Mute stops capture and speaking locally until all held chords release", async () => {
  const { mute, release } = talkKeys();
  expect(mute()).toBe(false);
  await guildCall();
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(isSpeaking("1")).toBe(true);
  expect(mute()).toBe(true);
  expect(isSpeaking("1")).toBe(false);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  io.drain.mockClear();
  mute("KeyK");
  release("KeyJ");
  window.dispatchEvent(Object.assign(new Event("keyup"), { code: "KeyK" }));
  await vi.advanceTimersByTimeAsync(20);
  expect(io.drain).not.toHaveBeenCalled();
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  expect(io.play).toHaveBeenLastCalledWith(frame);
  release("ControlLeft", false);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", [], null);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
});

test("releasing a temporary mute cannot undo a manual mute, deafen or input mode change", async () => {
  const { press, mute, release } = talkKeys();
  await guildCall();
  mute();
  toggleVoiceMute();
  release();
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
  toggleVoiceMute();
  mute();
  useAudio.setState({ deafened: true });
  release();
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, true, "off", [], null);
  useAudio.setState({ deafened: false });
  mute();
  setPushToTalk(true);
  expect(press()).toBe(false);
  release();
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(press()).toBe(true);
  expect(mute()).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", [], null);
});

test("losing focus holds regular mute until explicitly cleared, including after a late keyup", async () => {
  const { mute, release } = talkKeys();
  await guildCall();
  mute();
  window.dispatchEvent(new Event("blur"));
  release();
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
});

test("hiding a Stage while holding mute revokes speaker consent, not the regular mic setting", async () => {
  const { mute, release } = talkKeys();
  const self = await guildCall(liveStage);
  emit("VOICE_STATE_UPDATE", { ...self, suppress: false });
  await vi.advanceTimersByTimeAsync(20);
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  mute();
  document.dispatchEvent(new Event("visibilitychange"));
  release();
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
  expect(useAudio.getState().muted).toBe(false);
});

test("rekeying cannot reopen a held mic, and a disconnected hold cannot mute the next call", async () => {
  const { mute } = talkKeys();
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  mute();
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  await vi.advanceTimersByTimeAsync(120);
  expect(active()?.phase).toBe("connected");
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  emit("CONNECTION_CLOSED", null);
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  window.dispatchEvent(new Event("blur"));
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", [], null);
});

test("a move while holding Push to Mute joins muted and ignores the old key release", async () => {
  const { mute, release } = talkKeys();
  const self = await guildCall();
  mute();
  const moving = switchVoice(self, meeting);
  emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
  await moving;
  release();
  await vi.advanceTimersByTimeAsync(20);
  expect(join).toHaveBeenLastCalledWith("1", meeting.id, "join", null, true, false);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
});

test("a channel can require push to talk mid-call without changing self mute or stopping playback", async () => {
  const { press, release } = talkKeys();
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  exchange.mockResolvedValue({ ...connected, requiresPTT: true });
  await vi.advanceTimersByTimeAsync(20);
  expect(active()?.requiresPTT).toBe(true);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(press()).toBe(false);
  useAudio.setState({ pushToTalk: true, releaseDelay: 0 });
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  emit("VOICE_STATE_UPDATE", { user_id: "1", channel_id: "10", session_id: "here" });
  expect(press()).toBe(true);
  expect(isSpeaking("1")).toBe(false);
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "ptt", ["AQI="], null);
  expect(isSpeaking("1")).toBe(true);
  release("KeyZ");
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  release("ControlLeft", false);
  expect(isSpeaking("1")).toBe(false);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  expect(io.play).toHaveBeenCalledTimes(5);
  useAudio.setState({ pushToTalk: false });
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  exchange.mockResolvedValue(connected);
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
});

test("re-press cancels the tail, but focus loss and changes to a binding cut it immediately", async () => {
  const { press, release } = talkKeys();
  useAudio.setState({ pushToTalk: true, releaseDelay: 2000 });
  startVoice(dm(), "start");
  expect(press()).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  press();
  release();
  await vi.advanceTimersByTimeAsync(1999);
  expect(useLiveVoice.getState().talkKey).toBe("ctrl+J");
  press();
  await vi.advanceTimersByTimeAsync(1);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  release();
  window.dispatchEvent(new Event("blur"));
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(useLiveVoice.getState().talkKey).toBeNull();
  press();
  useKeybinds.setState([], true);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  press();
  release();
  await vi.advanceTimersByTimeAsync(2000);
  expect(useLiveVoice.getState().talkKey).toBeNull();
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
});

test("changing processing cancels a held shortcut and cannot change it into an open mic", async () => {
  const { press } = talkKeys();
  setPushToTalk(true);
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  expect(press()).toBe(true);
  useAudio.setState(({ processing }) => ({ processing: { ...processing, echoCancellation: false } }));
  expect(useLiveVoice.getState().talkKey).toBeNull();
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  setInputProfile("studio");
  await vi.advanceTimersByTimeAsync(20);
  expect(useAudio.getState().inputProfile).toBe("custom");
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "off", [], null);
  expect(press()).toBe(true);
});

test("a held key never reopens the mic after mute, suppression, hiding or reconnect", async () => {
  const { press } = talkKeys();
  useAudio.setState({ pushToTalk: true });
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  press();
  toggleVoiceMute();
  expect(press()).toBe(false);
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  press();
  exchange.mockResolvedValueOnce({ ...connected, canSpeak: false });
  await vi.advanceTimersByTimeAsync(20);
  expect(press()).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  press();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  press();
  emit("CONNECTION_CLOSED", null);
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  expect(useLiveVoice.getState().talkKey).toBeNull();
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
});

const stage = { id: "300", guild_id: "100", channel_id: "200", topic: "Discussion", privacy_level: 2 };

function stageChannel() {
  emit("GUILD_CREATE", {
    id: "100", owner_id: "1", channels: [{ id: "200", type: ChannelType.GUILD_STAGE_VOICE }], stage_instances: [stage],
  });
  const channel = getChannel("200");
  if (!channel) throw new Error("Missing Stage");
  return channel;
}

test("Stage calls never show the Clips indicator or warning", async () => {
  exchange.mockResolvedValue({ ...connected, clipsEnabled: true, clipsMayRecord: true });
  startVoice(stageChannel(), "stage", { stageId: stage.id });
  await vi.advanceTimersByTimeAsync(0);
  expect(active()?.clipsEnabled).toBe(false);
  expect(showToast).not.toHaveBeenCalled();
});

test("a Stage cannot use ordinary voice consent or a stale instance, even during device setup", async () => {
  const channel = stageChannel();
  startVoice(channel, "join");
  startVoice(channel, "stage", { stageId: "299" });
  expect(active()).toBeNull();
  startVoice(channel, "stage", { stageId: stage.id });
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "301" });
  await vi.advanceTimersByTimeAsync(0);
  expect(active()).toBeNull();
  expect(join).not.toHaveBeenCalled();
  expect(vi.mocked(openVoiceAudio).mock.calls[0][0].aborted).toBe(true);
});

const liveEvent = {
  id: "400", guild_id: "100", channel_id: stage.channel_id, entity_id: stage.id, entity_type: 1, status: 2,
  name: "Discussion", scheduled_start_time: "2030-01-01T10:00:00Z", scheduled_end_time: null,
};

test("a Stage host waits for their own voice session and starts speaking only after unmuting", async () => {
  const channel = stageChannel();
  emit("STAGE_INSTANCE_UPDATE", { ...stage, guild_scheduled_event_id: liveEvent.id });
  emit("GUILD_SCHEDULED_EVENT_CREATE", liveEvent);
  const request = vi.mocked(DiscordService.request).mockResolvedValue({ status: 204, body: null });
  startVoice(channel, "stage", { stageId: stage.id, event: liveEvent, host: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(getPath()).toBe("/channels/100/200");
  const self = { guild_id: "100", channel_id: stage.channel_id, user_id: "1", session_id: "here", suppress: true };
  emit("VOICE_STATE_UPDATE", { ...self, session_id: "away" });
  expect(request).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", self);
  emit("VOICE_STATE_UPDATE", self);
  expect(request.mock.calls).toEqual([["PATCH", "/guilds/100/voice-states/@me", null, {
    channel_id: stage.channel_id, suppress: false, silent: true, request_to_speak_timestamp: null,
  }]]);
  emit("VOICE_STATE_UPDATE", { ...self, suppress: false });
  await vi.advanceTimersByTimeAsync(20);
  expect(active()).toMatchObject({ canSpeak: true, stageMuted: true });
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
});

test("a different event cannot take over a pending voice join or activate its microphone", async () => {
  voiceRooms();
  const event = { ...liveEvent, entity_type: 2, entity_id: null, channel_id: lounge.id };
  emit("GUILD_SCHEDULED_EVENT_CREATE", event);
  join.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve("late"), 50)));
  startVoice(lounge, "join", { event });
  await vi.advanceTimersByTimeAsync(0);
  emit("GUILD_SCHEDULED_EVENT_DELETE", event);
  emit("GUILD_SCHEDULED_EVENT_CREATE", { ...event, id: "401" });
  await vi.advanceTimersByTimeAsync(50);
  expect(active()).toBeNull();
  expect(leave).toHaveBeenCalledWith("late");
  expect(getPath()).toBe("/channels/@me");
  expect(exchange).not.toHaveBeenCalled();
  expect(io.setEnabled).not.toHaveBeenCalledWith(true, true);
});

test("a Stage camera needs a local speaker and fresh consent after a demotion or session change", async () => {
  const self = { guild_id: "100", channel_id: "200", user_id: "1", session_id: "here", suppress: false };
  const picture = { data: "AQI=", key: true, timestamp: 90 };
  const camera = { stream: new EventTarget() as MediaStream, drain: () => picture, setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  const open = vi.mocked(openCamera).mockResolvedValue(camera);
  exchange.mockResolvedValue(withVideo);
  startVoice(stageChannel(), "stage", { stageId: stage.id, camera: cameraRequest() });
  await vi.advanceTimersByTimeAsync(0);
  const video = getCallVideo("200");
  for (const state of [{ ...self, suppress: true }, { ...self, session_id: "away" },
    { ...self, request_to_speak_timestamp: "2026-03-05T00:00:00Z" }]) {
    emit("VOICE_STATE_UPDATE", state);
    await vi.advanceTimersByTimeAsync(20);
    video?.toggle();
    expect(useLiveVoice.getState().camera).toBe("unavailable");
  }
  expect(open).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", self);
  await vi.advanceTimersByTimeAsync(20);
  expect(useLiveVoice.getState().camera).toBe("off");
  video?.toggle();
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], { camera: true, frame: picture, sinks: {} });
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...self, suppress: true }, self] });
  expect(open.mock.calls[0][0].aborted).toBe(true);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(active()?.stageMuted).toBe(true);
  video?.toggle();
  await vi.advanceTimersByTimeAsync(20);
  expect(open).toHaveBeenCalledTimes(1);
  expect(exchange.mock.calls.at(-1)?.[5]).toBeNull();
  video?.toggle();
  await vi.advanceTimersByTimeAsync(20);
  expect(video?.preview).toBe(camera.stream);
  emit("VOICE_STATE_UPDATE", { ...self, session_id: "away" });
  expect(open.mock.calls[1][0].aborted).toBe(true);
  expect(video?.preview).toBeUndefined();
});

test("Stage speaker consent is local and is lost on demotion, deafen and end", async () => {
  useAudio.setState({ muted: true });
  const self = { guild_id: "100", channel_id: "200", user_id: "1", session_id: "here", suppress: false };
  startVoice(stageChannel(), "stage", { stageId: stage.id });
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls).toEqual([["1", "200", "stage", "300", true, false]]);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(io.play).toHaveBeenCalledWith(frame);
  emit("VOICE_STATE_UPDATE", { ...self, request_to_speak_timestamp: "2026-03-05T00:00:00Z" });
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(active()).toMatchObject({ canSpeak: false, stageMuted: true });
  emit("VOICE_STATE_UPDATE", self);
  await vi.advanceTimersByTimeAsync(20);
  expect(active()).toMatchObject({ canSpeak: true, stageMuted: true });
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  toggleVoiceMute();
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(io.setEnabled).toHaveBeenLastCalledWith(true, true);
  expect(exchange).toHaveBeenLastCalledWith("active", false, false, "activity", ["AQI="], null);
  expect(isSpeaking("1", "200")).toBe(true);
  emit("VOICE_STATE_UPDATE", { ...self, suppress: true });
  expect(isSpeaking("1")).toBe(false);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  emit("VOICE_STATE_UPDATE", self);
  await vi.advanceTimersByTimeAsync(20);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
  expect(active()?.stageMuted).toBe(true);
  toggleVoiceMute();
  useAudio.setState({ deafened: true });
  useAudio.setState({ deafened: false });
  await vi.advanceTimersByTimeAsync(20);
  expect(active()?.stageMuted).toBe(true);
  emit("STAGE_INSTANCE_DELETE", { ...stage, id: "299" });
  expect(active()?.stageId).toBe(stage.id);
  emit("STAGE_INSTANCE_DELETE", stage);
  expect(active()).toBeNull();
  expect(leave.mock.calls).toEqual([["active"]]);
  expect(useAudio.getState().muted).toBe(true);
  expect(showToast).not.toHaveBeenCalled();
});

const lounge: Channel = { id: "201", guild_id: "100", type: ChannelType.GUILD_VOICE };
const meeting: Channel = { id: "202", guild_id: "100", type: ChannelType.GUILD_VOICE, user_limit: 1 };
const liveStage: Channel = { id: stage.channel_id, guild_id: "100", type: ChannelType.GUILD_STAGE_VOICE };

function voiceRooms() {
  const permissions = Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.SPEAK;
  emit("GUILD_CREATE", {
    id: "100", owner_id: "9", roles: [{ id: "100", permissions: String(permissions) }],
    channels: [lounge, meeting, liveStage], stage_instances: [stage],
  });
}

const doorPermissions = Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.SPEAK | Permissions.USE_SOUNDBOARD;
const doorState = { guild_id: "100", channel_id: lounge.id, user_id: "1", session_id: "here", self_mute: true };
const entrance = vi.mocked(DiscordService.playEntranceSound);
const doorbell = { guild_id: "100", sound_id: "881", name: "Doorbell", volume: 0.4 };
const doorList = { guild_id: "100", soundboard_sounds: [doorbell] };

function roomLogin(bucket: number, user = "1") {
  const hash = murmurhash3("2026-06_guild_rooms");
  emit("READY", { session_id: "here", auth_session_id_hash: "account", user: { id: user }, users: [{ id: "2" }],
    apex_experiments: { assignments: { 1: { [user]: { assignments: [[hash, 0, 8]] } } } }, guilds: [] });
  emit("GUILD_CREATE", { id: "100", owner_id: "9", roles: [{ id: "100", permissions: String(doorPermissions) }],
    experiments: { assignments: [[hash, bucket]] }, channels: [lounge, meeting], members: [{ user_id: user, roles: [] }] });
}

const seat = { user_id: "1", seat: 9, position: { x: 51.7, y: 57 }, status_id: 0 };
const roomBody = { room_id: lounge.id, background: 0, users: [seat], objects: {} };
const roomResponse = { status: 200, body: roomBody };
const roomRequest = vi.mocked(DiscordService.request);

async function sitDown(bucket = 3) {
  roomLogin(bucket);
  join.mockImplementationOnce(async () => { emit("VOICE_STATE_UPDATE", doorState); return "room"; });
  roomRequest.mockResolvedValueOnce(roomResponse);
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  const room = activeRoom(lounge.id);
  if (!room?.data) throw new Error("Missing Living Room");
  return room;
}

const pin = { x: 74.4, y: 17 };
const peerNote = { object_type: 1, object_id: "77", created_by: "2", position: pin, content: "Watch night" };
const potted = { object_type: 2, object_id: "8796093022208" };
const roomObjects = { 1: [peerNote], 2: [potted] };

test("the room plant ages from creation until its first water, then from the gateway timestamp", () => {
  const { plant } = readObjects(roomObjects);
  const origin = 1420070400000 + 2097152;
  expect(plant?.watered).toBe(origin);
  expect(growth(plant?.watered, origin + 1_799_999)).toEqual({ stage: 0, next: 1 });
  expect(growth(plant?.watered, origin + 1_800_000)).toEqual({ stage: 1, next: 1_800_000 });
  expect(growth(plant?.watered, origin + 3_600_000)).toEqual({ stage: 2 });
  const watered = readObjects({ 2: [{ ...potted, updated_at: new Date(origin + 3_500_000).toISOString() }] });
  expect(growth(watered.plant?.watered, origin + 3_600_000)).toEqual({ stage: 0, next: 1_700_000 });
});

test("notes wait for the caller's own pin, not a peer's pin at the same location or a stale HTTP response", async () => {
  const room = await sitDown();
  roomRequest.mockResolvedValueOnce(roomResponse);
  const text = "a".repeat(512);
  const moving = createNote(room, text, pin);
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: roomObjects });
  await moving;
  expect(room.creating.has(pin)).toBe(true);
  const own = { ...peerNote, content: text, object_id: "78", created_by: "1" };
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: { 1: [peerNote, { ...own, position: { x: 1, y: 2 } }] } });
  expect(room.creating.has(pin)).toBe(true);
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: { 1: [peerNote, { ...own, object_id: "79" }] } });
  expect(room.creating.size).toBe(0);
  expect(room.data?.notes.get("79")?.content).toBe(text);
  expect(roomRequest.mock.calls.slice(1)).toEqual([["POST", "/guilds/100/rooms/201/objects", null, { object_type: 1, content: text, position: pin }]]);
});

test("only joined occupants can clean up another person's note or water the exact plant", async () => {
  const room = await sitDown();
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: roomObjects });
  await changeObject(room, "delete", potted.object_id);
  await changeObject(room, "water", peerNote.object_id);
  await changeObject(room, "delete", "../77");
  roomRequest.mockResolvedValueOnce({ status: 403, body: { message: "not public" } });
  const removal = changeObject(room, "delete", "77");
  const again = changeObject(room, "delete", "77");
  await Promise.all([removal, again]);
  expect(room.data?.notes.get("77")).toEqual(peerNote);
  expect(showToast).toHaveBeenCalledWith("Oh no! Something went wrong.", { kind: "error" });
  roomRequest.mockResolvedValueOnce({ status: 204, body: null });
  await changeObject(room, "water", potted.object_id);
  roomRequest.mockResolvedValueOnce({ status: 204, body: null });
  await changeObject(room, "delete", "77");
  emit("GUILD_ROOM_UPDATE", roomBody);
  await changeObject(room, "delete", "77");
  expect(room.data?.notes.size).toBe(0);
  const remove = ["DELETE", "/guilds/100/rooms/201/objects/77", null, { object_type: 1 }];
  expect(roomRequest.mock.calls.slice(1)).toEqual([remove,
    ["POST", "/guilds/100/rooms/201/objects/8796093022208/update", null, { object_type: 2 }], remove]);
});

test("the noninteractive treatment ignores incoming room objects and never writes", async () => {
  const room = await sitDown(2);
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: roomObjects });
  expect(room.data?.notes.size).toBe(0);
  expect(room.data?.plant).toBeUndefined();
  await createNote(room, "test", pin);
  await changeObject(room, "delete", "77");
  await changeObject(room, "water", potted.object_id);
  expect(roomRequest).toHaveBeenCalledTimes(1);
});

test("invalid content or coordinates, duplicate submission and the twentieth note bound are enforced before sending", async () => {
  const room = await sitDown();
  const many = Array.from({ length: 19 }, (_, i) => ({ ...peerNote, object_id: String(100 + i) }));
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: { 1: [...many, { ...peerNote, object_id: "../1" }, { ...peerNote, position: { x: -1, y: 12 } }] } });
  await createNote(room, "a".repeat(513), pin);
  await createNote(room, "   ", pin);
  await createNote(room, "bad", { x: 101, y: 10 });
  await createNote(room, "bad", { x: 2, y: NaN });
  roomRequest.mockResolvedValueOnce({ status: 403, body: {} });
  const pending = createNote(room, "rejected", pin);
  const blocked = createNote(room, "over capacity", { x: 0, y: 0 });
  await Promise.all([pending, blocked]);
  expect(room.creating.size).toBe(0);
  roomRequest.mockResolvedValueOnce(roomResponse);
  await createNote(room, "allowed", { x: 100, y: 0 });
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: { 1: [...many, peerNote] } });
  await createNote(room, "full", pin);
  expect(roomRequest.mock.calls.slice(1).map(call => call[3])).toEqual([
    { object_type: 1, content: "rejected", position: pin }, { object_type: 1, content: "allowed", position: { x: 100, y: 0 } },
  ]);
});

test("a retired room cannot clear a new call's pending pin or write from an old note popup", async () => {
  const first = await sitDown();
  emit("GUILD_ROOM_UPDATE", { ...roomBody, objects: roomObjects });
  let rejectOld!: (result: typeof roomResponse) => void;
  roomRequest.mockReturnValueOnce(new Promise<typeof roomResponse>(done => { rejectOld = done; }));
  const pending = createNote(first, "previous", pin);
  leaveVoice();
  const next = await sitDown();
  roomRequest.mockResolvedValueOnce(roomResponse);
  await createNote(next, "current", pin);
  await changeObject(first, "delete", "77");
  await createNote(first, "outdated", pin);
  rejectOld({ ...roomResponse, status: 403 });
  await pending;
  expect(next.creating.has(pin)).toBe(true);
  expect(first.creating.size).toBe(0);
  expect(roomRequest).toHaveBeenCalledTimes(4);
  expect(showToast).not.toHaveBeenCalled();
});
test("previewing a Living Room does not start voice, connect a seat or switch the last view", async () => {
  roomLogin(5);
  roomRequest.mockResolvedValueOnce({ status: 200, body: { ...roomBody, users: [] } });
  const leave = visitRoom(lounge);
  await vi.advanceTimersByTimeAsync(0);
  expect(roomRequest.mock.calls.map(args => args.slice(0, 2))).toEqual([["GET", "/guilds/100/rooms/201"]]);
  expect(join).not.toHaveBeenCalled();
  expect(activeRoom(lounge.id)).toBeUndefined();
  leave?.();
});

test("join waits for the correct voice state and sends the selected seat exactly once", async () => {
  roomLogin(1);
  roomRequest.mockResolvedValueOnce(roomResponse);
  startVoice(lounge, "join", { room: { background: 0, seat: 9 } });
  await vi.advanceTimersByTimeAsync(0);
  expect(roomRequest).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", doorState);
  emit("VOICE_STATE_UPDATE", { ...doorState, self_mute: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(roomRequest.mock.calls).toEqual([["POST", "/guilds/100/rooms/201/connect", null, { seat: 9, position: seat.position }]]);
  expect(activeRoom(lounge.id)?.data?.users.get("1")).toEqual(seat);
});

test.each([0, 6, -1])("unassigned or unknown treatment %i cannot connect or fetch", async bucket => {
  roomLogin(bucket);
  expect(visitRoom(lounge)).toBeUndefined();
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", doorState);
  await vi.advanceTimersByTimeAsync(0);
  expect(active()?.phase).toBe("connected");
  expect(roomRequest).not.toHaveBeenCalled();
});

test("a canceled join or another device cannot acquire the room", async () => {
  roomLogin(2);
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { ...doorState, session_id: "elsewhere" });
  leaveVoice();
  emit("VOICE_STATE_UPDATE", doorState);
  await vi.advanceTimersByTimeAsync(0);
  expect(roomRequest).not.toHaveBeenCalled();
});

test("a seat move rolls back just the failed local change over a newer gateway snapshot", async () => {
  const room = await sitDown();
  expect(roomRequest.mock.calls[0][3]).toEqual({ seat: 0, position: { x: 0, y: 0 } });
  const remote = { ...seat, user_id: "2", seat: 4, position: { x: 12.5, y: 69 } };
  emit("GUILD_ROOM_UPDATE", { ...roomBody, users: [seat, remote] });
  await updateRoom(room, { seat: 4 });
  await updateRoom(room, { seat: 23 });
  expect(roomRequest).toHaveBeenCalledTimes(1);
  roomRequest.mockResolvedValueOnce({ status: 409, body: { message: "private response" } });
  const move = updateRoom(room, { seat: 22 });
  expect(room.data?.users.get("1")?.seat).toBe(22);
  expect(roomRequest.mock.calls[1][3]).toEqual({ user_seat: 22, user_position: { x: 36, y: 53.8 } });
  const overlapping = updateRoom(room, { status: 2 });
  expect(roomRequest).toHaveBeenCalledTimes(2);
  emit("GUILD_ROOM_UPDATE", { ...roomBody, background: 1, users: [seat, { ...remote, status_id: 3 }] });
  await Promise.all([overlapping, move]);
  expect(room.data?.users.get("1")).toEqual(seat);
  expect(room.data?.users.get("2")?.status_id).toBe(3);
  expect(room.data?.background).toBe(1);
  expect(showToast).toHaveBeenCalledWith("Oh no! Something went wrong.", { kind: "error" });
  emit("GUILD_ROOM_DISCONNECT", { room_id: lounge.id, user_id: "2" });
  expect(room.data?.users.has("2")).toBe(false);
});

test("variants, posture and unsetting state use their assigned capabilities", async () => {
  const room = await sitDown(5);
  roomRequest.mockResolvedValueOnce({ status: 200, body: { ...roomBody, background: 1 } });
  await updateRoom(room, { background: 1 });
  expect(room.data?.background).toBe(1);
  roomRequest.mockResolvedValueOnce({ status: 200, body: { ...roomBody, users: [{ ...seat, status_id: 4 }] } });
  await updateRoom(room, { status: 4 });
  expect(room.data?.users.get("1")?.status_id).toBe(4);
  roomRequest.mockResolvedValueOnce(roomResponse);
  await updateRoom(room, { status: 0 });
  await updateRoom(room, { status: 7 });
  expect(roomRequest.mock.calls.slice(1).map(call => call[3])).toEqual([
    { background: 1 }, { user_status_id: 4, user_status_text: "Controller" }, { user_status_id: 0, user_status_text: "" },
  ]);
  expect(room.data?.users.get("1")?.status_id).toBe(0);
});

test("postures and room selection are disabled in treatment four", async () => {
  const room = await sitDown(4);
  await updateRoom(room, { status: 1 });
  await updateRoom(room, { background: 1 });
  expect(roomRequest).toHaveBeenCalledTimes(1);
});

test.each(["leave", "reauth", "switch", "preview", "deleted"])("Living Room access ends on %s and a late response cannot restore it", async reason => {
  const room = await sitDown();
  roomRequest.mockResolvedValueOnce(roomResponse);
  const move = updateRoom(room, { seat: 1 });
  if (reason === "leave") leaveVoice();
  if (reason === "reauth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (reason === "switch") emit("VOICE_STATE_UPDATE", { ...doorState, channel_id: meeting.id });
  if (reason === "preview") useRolePreviewStore.setState({ byGuild: new Map([["100", { userId: "1", roleIds: [] }]]) });
  if (reason === "deleted") emit("CHANNEL_DELETE", lounge);
  await move;
  await updateRoom(room, { status: 3 });
  emit("GUILD_ROOM_UPDATE", roomBody);
  expect(activeRoom(lounge.id)).toBeUndefined();
  expect(room.data).toBeUndefined();
  expect(roomRequest).toHaveBeenCalledTimes(2);
});

test("grid resets on disconnect unless the device preference was enabled for this login", async () => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key), setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key) });
  const first = await sitDown();
  roomGrid(first, true);
  expect(useRoomView.getState().grid).toBe(true);
  leaveVoice();
  expect(useRoomView.getState().grid).toBe(false);
  const second = await sitDown();
  changeRoomView("1", { remember: true });
  roomGrid(second, true);
  leaveVoice();
  roomLogin(1, "3");
  expect(useRoomView.getState()).toMatchObject({ account: "3", remember: false, grid: false });
  roomGrid(second, false);
  roomLogin(1);
  expect(useRoomView.getState()).toMatchObject({ account: "1", remember: true, grid: true });
});

async function echoRoom(bucket = 1) {
  const hash = murmurhash3("2026-09-soundboard-echo");
  emit("READY", { session_id: "here", auth_session_id_hash: "account", user: { id: "1" }, users: [{ id: "2" }],
    apex_experiments: { assignments: { 1: { 1: { assignments: [[hash, 0, 8]] } } } }, guilds: [] });
  emit("GUILD_CREATE", { id: "100", owner_id: "9", roles: [{ id: "100", permissions: String(doorPermissions) }],
    experiments: { assignments: [[hash, bucket]] }, channels: [lounge, meeting], members: [{ user_id: "1", roles: [] }] });
  join.mockImplementation(async () => { emit("VOICE_STATE_UPDATE", doorState); return "active"; });
  useAudio.setState({ muted: true, deafened: false });
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { ...doorState, user_id: "2", session_id: "guest" });
  const call = active();
  if (!call) throw new Error("Missing call");
  return call;
}

let effectSeq = 0;
function playEffect(fields: Record<string, unknown> = {}, s = ++effectSeq) {
  dispatch({ t: "VOICE_CHANNEL_EFFECT_SEND", s, d: { guild_id: "100", channel_id: lounge.id, user_id: "2",
    sound_id: 3, name: "Ping", sound_volume: 0, emoji: { name: E.wave }, animation_type: 0, animation_id: 12, ...fields } });
}

test("a repeated play refreshes the same combo, never reorders or credits a speculative replay", async () => {
  const call = await echoRoom();
  playEffect();
  const entry = useEchoes.getState().active.get("3");
  if (!entry) throw new Error("Missing echo");
  playEffect({ sound_id: "41", source_guild_id: "500", name: "Boop" });
  await vi.advanceTimersByTimeAsync(7000);
  playEffect({ user_id: "1", is_echo: true, author_id: "2" });
  playEffect({ user_id: "1", is_echo: true, author_id: "2" });
  const echoes = useEchoes.getState().active;
  expect([...echoes.keys()]).toEqual(["3", "41"]);
  expect(echoes.get("3")).toMatchObject({ count: 3, latest: "1", author: "2" });
  expect([...echoes.get("3")?.participants.keys() ?? []]).toEqual(["2", "1"]);
  await vi.advanceTimersByTimeAsync(7499);
  playEffect({}, effectSeq);
  expect(currentEcho(entry)).toBe(true);
  await sendSoundboardEcho(call, entry);
  expect(DiscordService.sendSoundboardEcho).toHaveBeenCalledWith("active", "0", "3");
  expect(DiscordService.sendVoiceSound).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(useEchoes.getState().active.size).toBe(0);
  expect(useEchoes.getState().expired.get("3")?.count).toBe(3);
  playEffect();
  await expect(sendSoundboardEcho(call, entry)).rejects.toThrow();
  expect(DiscordService.sendSoundboardEcho).toHaveBeenCalledOnce();
  expect(useEchoes.getState().expired.has("3")).toBe(false);
  leaveVoice();
  expect(useEchoes.getState().active.size + useEchoes.getState().expired.size).toBe(0);
});

test("standalone and own emoji animations do not require the guild echo rollout", async ({ onTestFinished }) => {
  await echoRoom(0);
  const receive = vi.fn();
  onTestFinished(subscribeVoiceEffects(lounge.id, receive));
  playEffect({ user_id: "1", name: undefined, sound_id: undefined });
  playEffect();
  playEffect({ guild_id: "200" });
  playEffect({ channel_id: meeting.id });
  playEffect({ user_id: "3" });
  playEffect({ emoji: { name: "not a unicode emoji" } });
  expect(receive.mock.calls.map(([event]) => [event.userId, event.sessionId, event.animationType, event.animationId])).toEqual([
    ["1", "here", 0, 12], ["2", "guest", 0, 12],
  ]);
  expect(useEchoes.getState().active.size).toBe(0);
  leaveVoice();
  playEffect();
  expect(receive).toHaveBeenCalledTimes(2);
});

test.each(["peer", "block", "ignore", "session", "rekey", "media"])("replay authority ends with %s changes", async (reason) => {
  const call = await echoRoom();
  playEffect({ sound_id: Number.MAX_SAFE_INTEGER + 1 });
  playEffect({ source_guild_id: "0000" });
  playEffect({ name: "" });
  playEffect({ author_id: "98" });
  expect(useEchoes.getState().active.size).toBe(0);
  playEffect({ source_guild_id: "500" });
  const entry = useEchoes.getState().active.get("3");
  if (!entry) throw new Error("Missing echo");
  if (reason === "peer") emit("VOICE_STATE_UPDATE", { ...doorState, user_id: "2", session_id: "different" });
  if (reason === "block") emit("RELATIONSHIP_ADD", { id: "2", type: 2 });
  if (reason === "ignore") emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  if (reason === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "another" });
  if (reason === "rekey") exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  if (reason === "media") exchange.mockResolvedValue({ ...connected, mediaSessionId: "next" });
  await vi.advanceTimersByTimeAsync(120);
  await expect(sendSoundboardEcho(call, entry)).rejects.toThrow();
  expect(DiscordService.sendSoundboardEcho).not.toHaveBeenCalled();
  expect(useEchoes.getState().active.size).toBe(0);
});

function doorRooms(override = true) {
  const user_settings = { guilds: { guilds: {
    "0": { joinSound: { soundId: "2" } },
    "100": override ? { joinSound: { guildId: "100", soundId: "881" } } : { hubProgress: 3 },
  } } };
  emit("READY", { session_id: "here", auth_session_id_hash: "account", user: { id: "1", premium_type: 2 }, guilds: [], user_settings });
  emit("GUILD_CREATE", { id: "100", owner_id: "9", roles: [{ id: "100", permissions: String(doorPermissions) }],
    channels: [lounge, meeting], members: [{ user_id: "1", roles: [] }] });
  useAudio.setState({ muted: true, deafened: false });
  vi.mocked(DiscordService.gatewaySend).mockResolvedValue(undefined);
  vi.mocked(DiscordService.request).mockResolvedValue({ status: 200, body: {
    default_sounds: [{ sound_id: 2, name: "Airhorn", volume: 0.3 }], premium_sounds: [],
  } });
  join.mockImplementation(async (_, channel_id) => {
    emit("VOICE_STATE_UPDATE", { ...doorState, channel_id });
    return "active";
  });
  entrance.mockRejectedValue(new Error("unavailable"));
}

test.each(["choice", "permission", "session", "removed"])("queued entrance edit rechecks %s at the time of saving", async (reason) => {
  doorRooms(false);
  const release = watchPickerSounds(["100"]);
  emit("SOUNDBOARD_SOUNDS", doorList);
  const sound = getGuildSounds("100")?.[0];
  const owner = useUserStore.getState().authSession;
  if (!owner || !sound) throw new Error("missing sound or user");
  const next = reason === "choice" ? "5" : "2";
  const save = vi.mocked(DiscordService.updateUserSettings).mockResolvedValue({
    settings: { guilds: { guilds: { "0": { joinSound: { soundId: next } } } } },
  });
  const previous = updateUserSettings({ appearance: { timestampHourCycle: "H23" } });
  const edit = setEntranceSound("100", sound, owner);
  release();
  if (reason === "permission") emit("USER_UPDATE", { id: "1", perks: { active_perks_bitmask: [16] } });
  if (reason === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  if (reason === "removed") emit("GUILD_SOUNDBOARD_SOUND_DELETE", doorbell);
  const [result] = await Promise.allSettled([edit, previous]);
  expect(result.status).toBe("rejected");
  expect(save).toHaveBeenCalledTimes(1);
});

test("losing the custom call sound grant still allows removing an override but not suppressing the inherited default", async () => {
  doorRooms();
  const owner = useUserStore.getState().authSession;
  if (!owner) throw new Error("missing user");
  emit("USER_UPDATE", { id: "1", perks: { active_perks_bitmask: [16] } });
  const save = vi.mocked(DiscordService.updateUserSettings).mockResolvedValue({ settings: { guilds: { guilds: { "0": { joinSound: { soundId: "2" } } } } } });
  await setEntranceSound("100", null, owner);
  expect(save).toHaveBeenCalledWith("1", { guilds: { guilds: { "100": { joinSound: null } } } });
  await expect(setEntranceSound("100", null, owner)).rejects.toThrow();
  expect(save).toHaveBeenCalledTimes(1);
});

test("self mute allows an inherited default once, even across a failed announcement and reconnect", async () => {
  doorRooms(false);
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  expect(entrance).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(entrance).toHaveBeenCalledWith("active", "0", "2");
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  await vi.advanceTimersByTimeAsync(200);
  expect(entrance).toHaveBeenCalledTimes(1);
  expect(DiscordService.sendVoiceSound).not.toHaveBeenCalled();
  expect(active()?.phase).toBe("connected");
  expect(useAudio.getState().muted).toBe(true);
});

test("silent admission is local to one join, not the next session's server override", async () => {
  doorRooms();
  startVoice(lounge, "join", { silentEntrance: true });
  await vi.advanceTimersByTimeAsync(120);
  expect(active()?.phase).toBe("connected");
  expect(DiscordService.gatewaySend).not.toHaveBeenCalled();
  expect(entrance).not.toHaveBeenCalled();
  leaveVoice();
  emit("VOICE_STATE_UPDATE", { ...doorState, channel_id: null });
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(20);
  expect(DiscordService.gatewaySend).toHaveBeenCalledWith(31, { guild_ids: ["100"] });
  emit("SOUNDBOARD_SOUNDS", doorList);
  await vi.advanceTimersByTimeAsync(120);
  expect(entrance).toHaveBeenCalledTimes(1);
  expect(entrance).toHaveBeenCalledWith("active", "100", "881");
  expect(DiscordService.request).not.toHaveBeenCalled();
});

test.each(["leave", "reauth", "grant", "settings", "deafen", "permission", "device", "stream", "unavailable", "late"])(
  "a pending entrance cannot play after %s or fall back to the global sound", async (reason) => {
    doorRooms();
    startVoice(lounge, "join");
    await vi.advanceTimersByTimeAsync(0);
    expect(DiscordService.gatewaySend).toHaveBeenCalledTimes(1);
    switch (reason) {
      case "leave": leaveVoice(); break;
      case "reauth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" }); break;
      case "grant": emit("USER_UPDATE", { id: "1", perks: { active_perks_bitmask: [16] } }); break;
      case "settings": emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {} }); break;
      case "deafen": useAudio.setState({ deafened: true }); break;
      case "permission": emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: String(doorPermissions & ~Permissions.USE_SOUNDBOARD) } }); break;
      case "device": emit("VOICE_STATE_UPDATE", { ...doorState, session_id: "elsewhere" }); break;
      case "stream": emit("VOICE_STATE_UPDATE", { ...doorState, self_stream: true }); break;
      case "late": await vi.advanceTimersByTimeAsync(10_001); break;
    }
    emit("SOUNDBOARD_SOUNDS", reason === "unavailable" ? { ...doorList, soundboard_sounds: [{ ...doorbell, available: false }] } : doorList);
    await vi.advanceTimersByTimeAsync(100);
    expect(entrance).not.toHaveBeenCalled();
    expect(DiscordService.request).not.toHaveBeenCalled();
  });

test("voice warnings cool down globally for one hour and per reviewed peer for two days, isolated by account", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const ready = (id: string) => emit("READY", { session_id: "here", user: { id }, guilds: [] });
  const now = Date.now(), hour = 3_600_000;
  acknowledgeVoicePeers(["2", "3"]);
  vi.setSystemTime(now + hour - 1);
  expect(needsVoiceWarning(["4"])).toBe(false);
  ready("5");
  expect(needsVoiceWarning(["2"])).toBe(true);
  ready("1");
  vi.setSystemTime(now + hour);
  expect(needsVoiceWarning(["2", "3"])).toBe(false);
  expect(needsVoiceWarning(["2", "4"])).toBe(true);
  vi.setSystemTime(now + 48 * hour - 1);
  expect(needsVoiceWarning(["3"])).toBe(false);
  vi.setSystemTime(now + 48 * hour);
  expect(needsVoiceWarning(["2"])).toBe(true);
});

test("no device or bridge join without peer review, including a new arrival during device setup", async () => {
  voiceRooms();
  const state = { guild_id: "100", channel_id: lounge.id, user_id: "2", session_id: "peer" };
  emit("VOICE_STATE_UPDATE", state);
  emit("RELATIONSHIP_ADD", { type: 2, id: "2" });
  startVoice(lounge, "join");
  expect(openVoiceAudio).not.toHaveBeenCalled();
  acknowledgeVoicePeers(["2"]);
  startVoice(lounge, "join");
  expect(openVoiceAudio).toHaveBeenCalledOnce();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "3" });
  emit("VOICE_STATE_UPDATE", { ...state, user_id: "3", session_id: "peer2" });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).not.toHaveBeenCalled();
  expect(active()).toBeNull();
});

test("a restricted Stage audience requires review before releasing the source call", async () => {
  const source = await guildCall();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  emit("VOICE_STATE_UPDATE", { guild_id: "100", channel_id: liveStage.id, user_id: "2", session_id: "peer" });
  await expect(switchVoice(source, liveStage, { stageId: stage.id })).rejects.toThrow();
  expect(active()?.channelId).toBe(lounge.id);
  expect(leave).not.toHaveBeenCalled();
  acknowledgeVoicePeers(["2"]);
  await expect(switchVoice(source, liveStage, { stageId: stage.id })).rejects.toThrow();
  expect(leave).not.toHaveBeenCalled();
  const moving = switchVoice(source, liveStage, { stageId: stage.id, stageReview: { stageId: stage.id, peers: new Map([["2", "ignored"]]) } });
  emit("RELATIONSHIP_ADD", { type: 2, id: "2" });
  await expect(moving).rejects.toThrow();
  expect(join).toHaveBeenCalledOnce();
});

test("Stage review applies only to that live Stage and roster, independently of regular voice cooldowns", async () => {
  voiceRooms();
  emit("RELATIONSHIP_ADD", { type: 2, id: "2" });
  emit("VOICE_STATE_UPDATE", { guild_id: "100", channel_id: liveStage.id, user_id: "2", session_id: "peer" });
  const peers = new Map([["2", "blocked"]] as const);
  startVoice(liveStage, "stage", { stageId: stage.id, stageReview: { stageId: "previous", peers } });
  startVoice(liveStage, "stage", { stageId: stage.id, stageReview: { stageId: stage.id, peers: new Map() } });
  expect(openVoiceAudio).not.toHaveBeenCalled();
  startVoice(liveStage, "stage", { stageId: stage.id, stageReview: { stageId: stage.id, peers } });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).toHaveBeenCalledExactlyOnceWith("1", liveStage.id, "stage", stage.id, true, false);
  expect(needsVoiceWarning(["2"])).toBe(true);
});

test("a Stage moderator must still be a moderator before opening the connection without review", async () => {
  voiceRooms();
  emit("GUILD_UPDATE", { id: "100", owner_id: "1" });
  emit("RELATIONSHIP_ADD", { type: 2, id: "2" });
  emit("VOICE_STATE_UPDATE", { guild_id: "100", channel_id: liveStage.id, user_id: "2", session_id: "peer" });
  startVoice(liveStage, "stage", { stageId: stage.id });
  expect(openVoiceAudio).toHaveBeenCalledOnce();
  emit("GUILD_UPDATE", { id: "100", owner_id: "9" });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).not.toHaveBeenCalled();
  expect(active()).toBeNull();
});

test("a restriction first reported after submission survives connection, clears on departure and does not leak to a new call", async () => {
  voiceRooms();
  join.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve("native"), 50)));
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  const peer = { guild_id: "100", channel_id: lounge.id, user_id: "2", session_id: "peer" };
  const warning = () => useLiveVoice.getState().peerWarning;
  emit("RELATIONSHIP_ADD", { type: 2, id: "2" });
  expect(warning()).toBeUndefined();
  emit("VOICE_STATE_UPDATE", peer);
  await vi.advanceTimersByTimeAsync(50);
  expect(active()?.phase).toBe("connected");
  const first = warning();
  expect(first?.get("2")).toBe("blocked");
  emit("VOICE_STATE_UPDATE", { ...peer, self_mute: true });
  expect(warning()).toBe(first);
  emit("VOICE_STATE_UPDATE", { ...peer, channel_id: meeting.id });
  expect(warning()).toBeUndefined();
  emit("VOICE_STATE_UPDATE", peer);
  expect(warning()).not.toBe(first);
  expect(warning()?.get("2")).toBe("blocked");
  emit("RELATIONSHIP_REMOVE", { id: "2" });
  expect(warning()).toBeUndefined();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  expect(warning()?.get("2")).toBe("ignored");
  leaveVoice();
  emit("VOICE_STATE_UPDATE", { ...peer, channel_id: null });
  emit("VOICE_STATE_UPDATE", peer);
  expect(warning()).toBeUndefined();
  expect(needsVoiceWarning(["2"])).toBe(true);
});

test("group calls warn on a new restriction but not local mute changes", async () => {
  await regionCall(ChannelType.GROUP_DM);
  const peer = { user_id: "2", channel_id: "10", session_id: "peer" };
  emit("VOICE_STATE_UPDATE", peer);
  emit("VOICE_STATE_UPDATE", { ...peer, self_mute: true });
  expect(useLiveVoice.getState().peerWarning).toBeUndefined();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  expect(useLiveVoice.getState().peerWarning?.get("2")).toBe("ignored");
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "2" });
  expect(useLiveVoice.getState().peerWarning).toBeUndefined();
});

test("verification before device setup and while opening audio prevents a guild join, but not recovery", async () => {
  voiceRooms();
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", roles: [] });
  emit("GUILD_UPDATE", { id: "100", verification_role_id: "123" });
  startVoice(lounge, "join");
  expect(openVoiceAudio).not.toHaveBeenCalled();
  expect(active()).toBeFalsy();
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", roles: ["123"] });
  startVoice(lounge, "join");
  expect(openVoiceAudio).toHaveBeenCalledTimes(1);
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", roles: [] });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).not.toHaveBeenCalled();
  expect(active()).toBeFalsy();
  emit("GUILD_UPDATE", { id: "100", verification_role_id: null });
  startVoice(lounge, "join");
  await vi.advanceTimersByTimeAsync(0);
  expect(join).toHaveBeenCalledTimes(1);
});

async function guildCall(channel = lounge) {
  voiceRooms();
  const audience = channel.type === ChannelType.GUILD_STAGE_VOICE;
  startVoice(channel, audience ? "stage" : "join", { stageId: audience ? stage.id : undefined });
  await vi.advanceTimersByTimeAsync(0);
  const state: VoiceState = {
    guild_id: "100", channel_id: channel.id, user_id: "1", session_id: "here", mute: false, deaf: false,
    self_mute: audience, self_deaf: false, self_video: false, suppress: audience, request_to_speak_timestamp: null,
  };
  emit("VOICE_STATE_UPDATE", state);
  return state;
}

test("returning to voice opens the connected room, not the last visited text channel, without joining twice", async () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  await guildCall();
  emit("CHANNEL_CREATE", { id: "204", guild_id: "100", type: ChannelType.GUILD_TEXT });
  navigate("/channels/100/204");
  expect(getPath()).toBe("/channels/100/204");
  runCallShortcut("returnToVoice");
  expect(getPath()).toBe("/channels/100/201");
  expect(join).toHaveBeenCalledOnce();
});

test("returning to a private call overrides the last visited conversation", async () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  await regionCall();
  emit("CHANNEL_CREATE", { id: "11", type: ChannelType.DM, recipient_ids: ["3"] });
  navigate("/channels/@me/11");
  expect(getPath()).toBe("/channels/@me/11");
  runCallShortcut("returnToVoice");
  expect(getPath()).toBe("/channels/@me/10");
  expect(join).toHaveBeenCalledOnce();
});

test("connected channel changes update the enabled camera, silence reduces fps and speech restores it", async () => {
  const camera = { stream: new EventTarget() as MediaStream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  const open = vi.mocked(openCamera).mockResolvedValue(camera);
  exchange.mockResolvedValue({ ...connected, video: { available: true, quality: 70 } });
  await guildCall();
  getCallVideo(lounge.id)?.toggle();
  await vi.advanceTimersByTimeAsync(20);
  expect(camera.setQuality).toHaveBeenLastCalledWith(70, false, false);
  emit("CHANNEL_UPDATE", { id: meeting.id, video_quality_mode: 2 });
  await vi.advanceTimersByTimeAsync(20);
  expect(camera.setQuality).toHaveBeenLastCalledWith(70, false, false);
  emit("CHANNEL_UPDATE", { id: lounge.id, video_quality_mode: 2 });
  await vi.advanceTimersByTimeAsync(20);
  expect(camera.setQuality).toHaveBeenLastCalledWith(70, true, false);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(camera.setQuality).toHaveBeenLastCalledWith(70, true, true);
  io.drain.mockReturnValueOnce(["AQI="]);
  await vi.advanceTimersByTimeAsync(20);
  expect(camera.setQuality).toHaveBeenLastCalledWith(70, true, false);
  toggleVoiceMute();
  emit("CHANNEL_UPDATE", { id: lounge.id, video_quality_mode: 1 });
  await vi.advanceTimersByTimeAsync(20);
  expect(camera.setQuality).toHaveBeenLastCalledWith(70, false, true);
  expect(open).toHaveBeenCalledOnce();
  leaveVoice();
});

async function startShare(channel = lounge) {
  vi.stubGlobal("VideoDecoder", class {});
  const self = await guildCall(channel);
  const owner = { ...self, user_id: "2", session_id: "peer", self_stream: true, suppress: false };
  emit("VOICE_STATE_UPDATE", owner);
  vi.mocked(DiscordService.stopWatching).mockResolvedValue(undefined);
  const poll = vi.mocked(DiscordService.exchangeStream).mockResolvedValue({ phase: "connected", frames: [frame] });
  return { owner, poll };
}

const playingGame = { type: 0, name: "Moon", application_id: "42", session_id: "game", party: { id: "party" },
  secrets: { join: "never-forward" } };
const caller = { user_id: "2", channel_id: "10", session_id: "peer" };
function playing(change = {}) {
  emit("PRESENCE_UPDATE", { user: { id: "2" }, status: "online", activities: [{ ...playingGame, ...change }] });
}

async function requestStream() {
  await regionCall();
  vi.mocked(DiscordService.request).mockResolvedValueOnce({ status: 200, body: [{ id: "42", name: "Moon" }] });
  await loadApplication("42", true);
  playing();
  emit("VOICE_STATE_UPDATE", caller);
  const id = idFromTimestamp(Date.now());
  const send = vi.mocked(AppService.askToStream).mockResolvedValue({ status: 200, body: { id } });
  const action = streamRequestAction(dm(), "2");
  if (!action || action.reason) throw new Error(action?.reason ?? "No stream request");
  return { action, send, id };
}

test("Ask to Stream sends only the selected peer, game and call and cools down for 30 seconds", async () => {
  const { action, send } = await requestStream();
  await Promise.all([action.send(), action.send()]);
  expect(send.mock.calls).toEqual([["1", "here", "active", { channelId: "10", userId: "2", voiceSessionId: "peer",
    applicationId: "42", activitySessionId: "game", partyId: "party" }]]);
  vi.setSystemTime(Date.now() + 29_999);
  expect(streamRequestAction(dm(), "2")?.reason).toBe("Request sent too recently");
  vi.setSystemTime(Date.now() + 1);
  expect(streamRequestAction(dm(), "2")).toMatchObject({ appName: "Moon", reason: undefined });
  expect(pickScreen).not.toHaveBeenCalled();
});

test.each(["login", "party", "game", "voice", "blocked", "streaming", "leave"])("stale Ask to Stream action rejects a change to %s", async what => {
  const { action, send } = await requestStream();
  if (what === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
  if (what === "party") playing({ party: { id: "other" } });
  if (what === "game") playing({ session_id: "other" });
  if (what === "voice") emit("VOICE_STATE_UPDATE", { ...caller, session_id: "other" });
  if (what === "blocked") emit("RELATIONSHIP_ADD", { id: "2", type: 2, user: { id: "2" } });
  if (what === "streaming") emit("VOICE_STATE_UPDATE", { ...caller, self_stream: true });
  if (what === "leave") leaveVoice();
  await action.send();
  expect(send).not.toHaveBeenCalled();
  expect(DiscordService.exchangeStream).not.toHaveBeenCalled();
});

test("console, embedded and non-game activities cannot become game requests in DMs", async () => {
  await requestStream();
  for (const change of [{ platform: "ps5" }, { platform: "ps4" }, { platform: "xbox" }, { type: 2 }, { flags: 256 },
    { application_id: "438122941302046720" }, { session_id: [] }]) {
    playing(change);
    expect(streamRequestAction(dm(), "2")).toBeUndefined();
  }
  playing({ platform: "desktop", flags: 0 });
  expect(streamRequestAction(dm(), "2")?.appName).toBe("Moon");
});

test.each(["matched", "expired", "deleted", "another message", "refused", "switched game", "left voice", "new login"])(
  "only the acknowledged outgoing request follows its original stream: %s", async what => {
    const { action, send, id } = await requestStream();
    vi.stubGlobal("VideoDecoder", class {});
    vi.stubGlobal("document", { hidden: false });
    vi.mocked(DiscordService.stopWatching).mockResolvedValue(undefined);
    const poll = vi.mocked(DiscordService.exchangeStream).mockResolvedValue({ phase: "connected", frames: [] });
    const row = { id, channel_id: "10", author: { id: "1" }, mentions: [{ id: "2" }], activity: { type: 6 }, application: { id: "42" } };
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "10", kind: "initial", limit: 50, messages: [row] });
    if (what === "refused") send.mockResolvedValueOnce({ status: 403, body: null });
    if (what === "another message") send.mockResolvedValueOnce({ status: 200, body: { id: idFromTimestamp(Date.now() - 1) } });
    await action.send();
    expect(poll).not.toHaveBeenCalled();
    if (what === "deleted") emit("MESSAGE_DELETE", { channel_id: "10", id });
    if (what === "expired") vi.setSystemTime(Date.now() + 600_000);
    if (what === "switched game") playing({ application_id: "43" });
    if (what === "left voice") emit("VOICE_STATE_UPDATE", { ...caller, channel_id: null });
    if (what === "new login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
    emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...caller, guild_id: "999", channel_id: null }, { ...caller, self_stream: true }] });
    await vi.advanceTimersByTimeAsync(0);
    if (what === "matched") {
      expect(poll).toHaveBeenCalledOnce();
      expect(poll.mock.calls[0][1]).toMatchObject({ ownerId: "2", sessionId: "peer" });
      stopWatching(useWatching.getState().streams[0].watch);
      emit("VOICE_STATE_UPDATE", { ...caller, self_stream: true });
      expect(poll).toHaveBeenCalledOnce();
    } else expect(poll).not.toHaveBeenCalled();
    expect(pickScreen).not.toHaveBeenCalled();
  });

test("stream replies require an unexpired request in this local call with sharing permission", async () => {
  const until = Date.now() + 600_000;
  expect(streamDenial(dm(), until)).toBe("qRXats");
  await regionCall();
  expect(streamDenial(dm(), until)).toBe("fac+eE");
  emit("VOICE_STATE_UPDATE", { user_id: "1", channel_id: "10", session_id: "here", self_stream: true });
  expect(streamDenial(dm(), until)).toBe("P0wwmM");
  vi.setSystemTime(until);
  expect(streamDenial(dm(), until)).toBe("u4QmWl");
  expect(pickScreen).not.toHaveBeenCalled();
});

test("a delayed floating surface cannot take over a replacement stream", async () => {
  const { owner, poll } = await startShare();
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  const first = poll.mock.calls[0][1].watch;
  stopWatching(useWatching.getState().streams[0].watch);
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  const next = useWatching.getState().streams[0]?.watch;
  expect(next).toBeGreaterThan(first);
  expect(attachStream(first, {} as HTMLCanvasElement, vi.fn())).toBeUndefined();
  expect(useWatching.getState().streams[0]?.watch).toBe(next);
  expect(poll).toHaveBeenCalledTimes(2);
});

test("login rotation withdraws drawing even if a stale media poll still reports support", async () => {
  await startShare();
  exchange.mockResolvedValue({ ...connected, drawingAvailable: true });
  useAudio.setState({ streamDrawingEnabled: true });
  await vi.advanceTimersByTimeAsync(200);
  expect(active()?.drawingAvailable).toBe(true);
  expect(exchange.mock.calls.at(-1)?.[5]?.allowDrawing).toBe(true);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  expect(active()?.drawingAvailable).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  expect(active()?.phase).toBe("connected");
  expect(active()?.drawingAvailable).toBeUndefined();
  expect(exchange.mock.calls.at(-1)?.[5]?.allowDrawing).toBeUndefined();
});

test("watching needs a live owner in this session and never follows a restarted share", async () => {
  const { owner, poll } = await startShare();
  watchStream(meeting.id, owner);
  watchStream(lounge.id, { ...owner, session_id: "stale" });
  expect(poll).not.toHaveBeenCalled();
  poll.mockResolvedValueOnce({ phase: "connected", frames: [frame, { ...frame, userId: "3" }] });
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  const watch = poll.mock.calls[0][1].watch;
  expect(io.playStream.mock.calls).toEqual([[watch, frame, 0.18]]);
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...owner, guild_id: "999", channel_id: null }] });
  expect(useWatching.getState().streams[0]?.watch).toBe(watch);
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...owner, self_stream: false }, owner] });
  expect(useWatching.getState().streams).toEqual([]);
  expect(DiscordService.stopWatching).toHaveBeenCalledWith("active", watch);
  await vi.advanceTimersByTimeAsync(100);
  expect(poll).toHaveBeenCalledOnce();
  expect(active()?.phase).toBe("connected");
});

test("viewer updates belong to a watch, pin voice sessions and distinguish omitted from empty", async () => {
  const { owner, poll } = await startShare();
  const peer = { ...owner, user_id: "3", session_id: "third", self_stream: false };
  emit("VOICE_STATE_UPDATE", peer);
  emit("VOICE_STATE_UPDATE", { ...peer, user_id: "4", channel_id: meeting.id });
  poll.mockResolvedValueOnce({ phase: "connected", viewerIds: ["1", "2", "3", "4", "3", "5"] });
  const viewers = () => useWatching.getState().streams[0]?.viewers;
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  expect(viewers()).toEqual(new Map([["1", "here"], ["3", "third"]]));
  emit("VOICE_STATE_UPDATE", { ...peer, session_id: "new" });
  await vi.advanceTimersByTimeAsync(20);
  expect(viewers()?.get("3")).not.toBe("new");
  expect(viewers()?.get("1")).toBe("here");
  poll.mockResolvedValueOnce({ phase: "connected", paused: true, viewerIds: [] });
  await vi.advanceTimersByTimeAsync(20);
  expect(viewers()).toBeUndefined();
  poll.mockResolvedValueOnce({ phase: "connected", viewerIds: ["3"] });
  await vi.advanceTimersByTimeAsync(100);
  expect(viewers()?.get("3")).toBe("new");
  stopWatching(useWatching.getState().streams[0].watch);
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  expect(viewers()).toBeUndefined();
});

test("a full stream permits manual retry and suppresses repeat notices until a matching late update", async () => {
  const { owner, poll } = await startShare();
  const attempt = async () => {
    poll.mockResolvedValueOnce({ phase: "ended", reason: "full" });
    watchStream(lounge.id, owner);
    await vi.advanceTimersByTimeAsync(0);
    expect(useWatching.getState().streams).toEqual([]);
    return useStreamFeedback.getState().prompt?.kind;
  };
  const dismiss = () => useStreamFeedback.setState({ prompt: undefined });
  const key = `guild:${owner.guild_id}:${lounge.id}:${owner.user_id}`;
  expect(await attempt()).toBe("full");
  dismiss();
  expect(await attempt()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(9999);
  emit("STREAM_UPDATE", { stream_key: key });
  await vi.advanceTimersByTimeAsync(1);
  emit("STREAM_CREATE", { stream_key: key + "0" });
  expect(await attempt()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(10_000);
  emit("STREAM_CREATE", { stream_key: key });
  expect(await attempt()).toBe("full");
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...owner, self_stream: false }, owner] });
  expect(useStreamFeedback.getState().prompt).toBeUndefined();
  expect(await attempt()).toBe("full");
  expect(poll).toHaveBeenCalledTimes(5);
  leaveVoice();
  expect(useStreamFeedback.getState().prompt).toBeUndefined();
});

test("role preview cannot add or replace a stream in a call already in progress", async () => {
  const { owner, poll } = await startShare();
  const second = { ...owner, user_id: "3", session_id: "next" };
  emit("VOICE_STATE_UPDATE", second);
  watchStream(lounge.id, owner);
  useRolePreviewStore.setState({ byGuild: new Map([["100", { userId: "1", roleIds: [] }]]) });
  watchStream(lounge.id, second);
  watchStream(lounge.id, second, true);
  expect(poll.mock.calls.map(([, input]) => input.ownerId)).toEqual([owner.user_id]);
  expect(DiscordService.stopWatching).not.toHaveBeenCalled();
  stopWatching(useWatching.getState().streams[0].watch);
  expect(useWatching.getState().streams).toEqual([]);
});

test("plain Watch replaces one stream, an explicit addition preserves it and the third joins both", async () => {
  const { owner, poll } = await startShare();
  const second = { ...owner, user_id: "3", session_id: "next" };
  const third = { ...owner, user_id: "4", session_id: "third" };
  emit("VOICE_STATE_UPDATE", second);
  emit("VOICE_STATE_UPDATE", third);
  const owners = () => useWatching.getState().streams.map(s => s.ownerId);
  watchStream(lounge.id, owner);
  const first = poll.mock.calls[0][1].watch;
  watchStream(lounge.id, second);
  expect(owners()).toEqual(["3"]);
  expect(DiscordService.stopWatching).toHaveBeenCalledWith("active", first);
  watchStream(lounge.id, owner, true);
  watchStream(lounge.id, third);
  watchStream(lounge.id, second);
  expect(owners()).toEqual(["3", "2", "4"]);
  const [a, b] = useWatching.getState().streams;
  await vi.advanceTimersByTimeAsync(0);
  expect(io.playStream.mock.calls).toEqual([[b.watch, frame, 0.18]]);
  stopWatching(first);
  setStreamVolume(first, 200);
  toggleStreamMute(first);
  expect(io.setStreamGain).not.toHaveBeenCalled();
  toggleStreamMute(a.watch);
  expect(io.setStreamGain.mock.calls).toEqual([[a.watch, 0]]);
  toggleStreamMute(a.watch);
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...owner, self_stream: false }, owner] });
  expect(owners()).toEqual(["3", "4"]);
  expect(io.stopStream).toHaveBeenLastCalledWith(b.watch);
  stopWatching(a.watch);
  expect(owners()).toEqual(["4"]);
  leaveVoice();
  expect(owners()).toEqual([]);
});

test("a stream failure or late response does not silence another broadcaster or replace its notice", async () => {
  const { owner, poll } = await startShare();
  const second = { ...owner, user_id: "3", session_id: "second" };
  emit("VOICE_STATE_UPDATE", second);
  poll.mockResolvedValueOnce({ phase: "ended", reason: "failed" });
  poll.mockResolvedValueOnce({ phase: "connected", frames: [{ ...frame, userId: "3" }] });
  poll.mockResolvedValueOnce({ phase: "ended", reason: "closed" });
  watchStream(lounge.id, owner);
  watchStream(lounge.id, second, true);
  await vi.advanceTimersByTimeAsync(0);
  const other = poll.mock.calls[1][1].watch;
  expect(io.playStream).toHaveBeenCalledWith(other, expect.objectContaining({ userId: "3" }), expect.any(Number));
  expect(io.stopStream).not.toHaveBeenCalledWith(other);
  await vi.advanceTimersByTimeAsync(25);
  expect(useStreamFeedback.getState().tiles.get("3")?.kind).toBe("closed");
  expect(useStreamFeedback.getState().tiles.get("2")?.kind).toBe("failed");
  watchStream(lounge.id, second);
  expect(useStreamFeedback.getState().tiles.has("3")).toBe(false);
  expect(useStreamFeedback.getState().tiles.get("2")?.kind).toBe("failed");
});

test("an outage silences playback, clears viewers, and never follows a failed or replaced share", async () => {
  const { owner, poll } = await startShare();
  poll.mockResolvedValueOnce({ phase: "connected", viewerIds: ["1"], frames: [frame] });
  poll.mockResolvedValueOnce({ phase: "connecting", reconnecting: true, frames: [frame] });
  poll.mockResolvedValueOnce({ phase: "ended", reason: "failed" });
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(20);
  expect(io.playStream).toHaveBeenCalledOnce();
  expect(io.stopStream).toHaveBeenCalled();
  expect(useWatching.getState().streams[0]).toMatchObject({ reconnecting: true, viewers: undefined });
  await vi.advanceTimersByTimeAsync(200);
  expect(useWatching.getState().streams).toEqual([]);
  expect(useStreamFeedback.getState().tiles.get(owner.user_id)).toMatchObject({ kind: "failed", sessionId: owner.session_id });
  expect(poll).toHaveBeenCalledTimes(3);
  emit("VOICE_STATE_UPDATE", { ...owner, session_id: "replacement" });
  expect(useStreamFeedback.getState().tiles.get(owner.user_id)).toBeUndefined();
  expect(active()?.phase).toBe("connected");
});

test.each([lounge, liveStage])("an ended stream only leaves a close action outside a Stage ($id)", async (channel) => {
  const { owner, poll } = await startShare(channel);
  poll.mockResolvedValueOnce({ phase: "ended", reason: "closed" });
  watchStream(channel.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  expect(useStreamFeedback.getState().tiles.get(owner.user_id)?.kind).toBe(channel.id === liveStage.id ? undefined : "closed");
  expect(useWatching.getState().streams).toEqual([]);
  expect(active()?.channelId).toBe(channel.id);
});

test("an unsupported share explains the codec limit without disconnecting voice", async () => {
  const { owner, poll } = await startShare();
  poll.mockResolvedValueOnce({ phase: "unsupported" });
  watchStream(lounge.id, owner);
  await vi.advanceTimersByTimeAsync(100);
  expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/VP9.*Opus/), { kind: "error" });
  expect(useWatching.getState().streams).toEqual([]);
  expect(io.playStream).not.toHaveBeenCalled();
  expect(active()?.phase).toBe("connected");
});

test("in-flight audio cannot cross a deafen, stop or account change", async () => {
  const { owner, poll } = await startShare();
  for (const action of ["deafen", "stop", "logout"]) {
    poll.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(connected), 10)));
    watchStream(lounge.id, owner);
    if (action === "deafen") {
      useAudio.setState({ deafened: true });
      expect(io.setStreamGain).toHaveBeenLastCalledWith(useWatching.getState().streams[0].watch, 0);
      useAudio.setState({ deafened: false });
    } else if (action === "stop") stopWatching(useWatching.getState().streams[0].watch);
    else emit("LOGOUT", null);
    await vi.advanceTimersByTimeAsync(10);
    expect(io.playStream).not.toHaveBeenCalled();
    if (action === "deafen") {
      expect(useWatching.getState().streams[0]?.phase).toBe("connected");
      stopWatching(useWatching.getState().streams[0].watch);
    } else expect(useWatching.getState().streams).toEqual([]);
  }
  expect(active()).toBeNull();
  expect(io.stopStream).toHaveBeenCalled();
});

test("an audience member loses a share on speaker demotion and must choose to watch again", async () => {
  const { owner, poll } = await startShare(liveStage);
  watchStream(liveStage.id, owner);
  await vi.advanceTimersByTimeAsync(0);
  expect(io.playStream).toHaveBeenCalledWith(poll.mock.calls[0][1].watch, frame, 0.18);
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [{ ...owner, suppress: true }, owner] });
  expect(useWatching.getState().streams).toEqual([]);
  watchStream(liveStage.id, owner);
  emit("RELATIONSHIP_ADD", { id: owner.user_id, type: 2 });
  expect(useWatching.getState().streams).toEqual([]);
  watchStream(liveStage.id, owner);
  expect(poll).toHaveBeenCalledTimes(2);
  expect(active()?.channelId).toBe(liveStage.id);
});

function screenSource(profile: ScreenProfile = { resolution: 720, fps: 30, width: 1280, height: 720 }) {
  const picture = { key: true, timestamp: 90000, data: "AQI=" };
  const drain = vi.fn<() => typeof picture | undefined>();
  const source = { stream: new EventTarget() as MediaStream, profile, drain, setQuality: vi.fn(), thumbnail: vi.fn(() => "test-image"),
    takeRate: () => ({ offered: 0, encoded: 0 }),
    changeQuality: vi.fn(async (quality: ScreenQuality): Promise<ScreenProfile> => ({ ...quality, width: 1280, height: 720 })) };
  const pick = vi.mocked(pickScreen).mockResolvedValue(source);
  const poll = vi.mocked(DiscordService.exchangeScreen).mockResolvedValue({ phase: "connected", quality: 100 });
  vi.mocked(DiscordService.stopSharing).mockResolvedValue(undefined);
  exchange.mockResolvedValue({ ...connected, canShare: true });
  return { source, pick, poll, picture };
}

function grantStream(id: string) {
  emit("CHANNEL_UPDATE", { id, permission_overwrites: [{ id: "100", type: 0, allow: String(Permissions.STREAM), deny: "0" }] });
}

test.each(["default", "account", "streamer", "pause", "withdraw", "end", "reconnect"])("preview requests cannot override %s privacy", async mode => {
  const { source, poll } = screenSource();
  const self = await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  if (mode === "account") mergeSettingsLocal({ voiceAndVideo: { disableStreamPreviews: true } });
  poll.mockResolvedValue({ phase: "connected", quality: 0, requestPreview: true, reconnecting: mode === "reconnect" });
  goLive(mode !== "default");
  await vi.advanceTimersByTimeAsync(120);
  expect(source.thumbnail).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", { ...self, self_stream: true });
  if (mode === "pause") toggleShareControl("pause");
  if (mode === "streamer") {
    useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
    useStreamerMode.setState({ enabled: false });
  }
  if (mode === "withdraw") mergeSettingsLocal({ voiceAndVideo: { disableStreamPreviews: true } });
  if (mode === "account" || mode === "withdraw") mergeSettingsLocal({ voiceAndVideo: { disableStreamPreviews: false } });
  if (mode === "end") stopSharing();
  await vi.advanceTimersByTimeAsync(260);
  expect(source.thumbnail).not.toHaveBeenCalled();
  expect(poll.mock.calls.some(([, input]) => input.thumbnail != null)).toBe(false);
  if (mode === "default" || mode === "account") expect(poll.mock.calls.some(([, input]) => input.previews)).toBe(false);
});

test("only an acknowledged share sends the one requested preview, even without spectators", async () => {
  const { source, poll } = screenSource();
  const self = await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive(true);
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { ...self, self_stream: true });
  poll.mockResolvedValueOnce({ phase: "connected", requestPreview: true, quality: 0 });
  await vi.advanceTimersByTimeAsync(300);
  expect(source.thumbnail).toHaveBeenCalledOnce();
  const sent = poll.mock.calls.filter(([, input]) => input.thumbnail != null);
  expect(sent).toEqual([["active", expect.objectContaining({ previews: true, thumbnail: "test-image", paused: false })]]);
  stopSharing();
  emit("VOICE_STATE_UPDATE", self);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  expect(poll.mock.calls.at(-1)?.[1].previews).toBeUndefined();
  expect(poll.mock.calls.at(-1)?.[1].share).not.toBe(sent[0][1].share);
});

test("only a confirmed, visible share can lend a muted preview, and an old dialog cannot hide its replacement", async () => {
  const { poll, source } = screenSource();
  const self = await guildCall();
  grantStream(lounge.id);
  const start = async () => {
    selectScreen(lounge.id);
    chooseScreenSource(false);
    await vi.advanceTimersByTimeAsync(0);
    goLive();
    await vi.advanceTimersByTimeAsync(0);
    const share = poll.mock.calls.at(-1)?.[1].share;
    if (!share) throw new Error("Missing screen share");
    return share;
  };
  const first = await start();
  const doc = Object.assign(new EventTarget(), { hasFocus: () => true, hidden: false });
  const node = { ownerDocument: doc, pause: vi.fn(), srcObject: null } as unknown as HTMLVideoElement;
  vi.stubGlobal("document", doc);
  expect(attachSharePreview(first, node)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...self, self_stream: true });
  const release = attachSharePreview(first, node);
  expect(node.srcObject).toBe(source.stream);
  expect(node.muted).toBe(true);
  release?.();
  expect(node.srcObject).toBeNull();
  setShareHidden(first, true);
  expect(attachSharePreview(first, node)).toBeUndefined();
  expect(useScreenShare.getState()).toMatchObject({ hidden: true, paused: false, phase: "connected" });
  expect(DiscordService.stopSharing).not.toHaveBeenCalled();
  stopSharing();
  emit("VOICE_STATE_UPDATE", self);
  const second = await start();
  emit("VOICE_STATE_UPDATE", { ...self, self_stream: true });
  setShareHidden(first, true, true);
  expect(attachSharePreview(first, node)).toBeUndefined();
  doc.hidden = true;
  expect(attachSharePreview(second, node)).toBeUndefined();
  doc.hidden = false;
  attachSharePreview(second, node);
  expect(node.srcObject).toBe(source.stream);
  stopSharing();
  expect(node.srcObject).toBeNull();
});

test("a restricted server stops capture before showing the notice and leaves the voice call intact", async () => {
  const { poll, pick, source } = screenSource();
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  poll.mockResolvedValueOnce({ phase: "connecting", quality: 0, reconnecting: true });
  poll.mockResolvedValueOnce({ phase: "ended", quality: 0, reason: "limited" });
  goLive();
  await vi.advanceTimersByTimeAsync(0);
  expect(source.setQuality).toHaveBeenLastCalledWith(0);
  expect(useScreenShare.getState().reconnecting).toBe(true);
  await vi.advanceTimersByTimeAsync(200);
  expect(useScreenShare.getState().phase).toBe("idle");
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(useStreamFeedback.getState().prompt).toMatchObject({ kind: "limited", channelId: lounge.id });
  expect(active()?.phase).toBe("connected");
  leaveVoice();
  expect(useStreamFeedback.getState().prompt).toBeUndefined();
});

test("cancelled screen selection and preview never start a broadcast, even if the picker finishes late", async () => {
  const { pick, source, poll } = screenSource();
  const self = await guildCall();
  selectScreen(lounge.id);
  expect(pick).not.toHaveBeenCalled();
  grantStream(lounge.id);
  pick.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(source), 50)));
  selectScreen(lounge.id);
  expect(useScreenShare.getState().phase).toBe("options");
  expect(pick).not.toHaveBeenCalled();
  chooseScreenSource(false);
  expect(useScreenShare.getState().phase).toBe("picking");
  goLive();
  stopSharing();
  await vi.advanceTimersByTimeAsync(50);
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(useScreenShare.getState().phase).toBe("idle");
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(100);
  expect(useScreenShare.getState().preview).toBe(source.stream);
  emit("VOICE_STATE_UPDATE", { ...self, session_id: "elsewhere" });
  goLive();
  expect(pick.mock.calls[1][0].aborted).toBe(true);
  expect(useScreenShare.getState().preview).toBeUndefined();
  expect(source.drain).not.toHaveBeenCalled();
  expect(poll).not.toHaveBeenCalled();
  expect(DiscordService.stopSharing).not.toHaveBeenCalled();
});

test("spectators persist through an unchanged poll but not a stopped or revoked broadcast", async () => {
  const { poll } = screenSource();
  const self = await guildCall();
  grantStream(lounge.id);
  emit("VOICE_STATE_UPDATE", { ...self, user_id: "2", session_id: "peer" });
  const viewers = () => useScreenShare.getState().viewers;
  for (const stop of [stopSharing, () => emit("CHANNEL_UPDATE", { id: lounge.id, permission_overwrites: [] })]) {
    selectScreen(lounge.id);
    chooseScreenSource(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(viewers()).toBeUndefined();
    poll.mockResolvedValueOnce({ phase: "connected", quality: 100, viewerIds: ["1", "2"] });
    goLive();
    await vi.advanceTimersByTimeAsync(50);
    expect(viewers()).toEqual(new Map([["2", "peer"]]));
    stop();
    expect(viewers()).toBeUndefined();
  }
});

test("the preset follows the current room and remembers only confirmed choices for this account", async () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const { pick } = screenSource();
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false, "documents");
  await vi.advanceTimersByTimeAsync(0);
  expect(pick.mock.calls[0][4]).toEqual({ resolution: 0, fps: 5 });
  stopSharing();
  expect(lastScreenChoice("1")).toBe("gaming");
  selectScreen(lounge.id);
  chooseScreenSource(false, { resolution: 1440, fps: 60 });
  await vi.advanceTimersByTimeAsync(0);
  expect(pick.mock.calls[1][4]).toEqual({ resolution: 720, fps: 30 });
  goLive();
  expect(lastScreenChoice("1")).toEqual({ resolution: 720, fps: 30 });
  expect(lastScreenChoice("2")).toBe("gaming");
  expect(screenQuality("gaming", ScreenPerk.FPS60)).toEqual({ resolution: 720, fps: 60 });
  expect(screenQuality("gaming", ScreenPerk.HD | ScreenPerk.FPS60)).toEqual({ resolution: 1440, fps: 60 });
  expect(screenQuality("documents", ScreenPerk.HD)).toEqual({ resolution: 0, fps: 5 });
  expect(screenQuality("documents", ScreenPerk.Source)).toEqual({ resolution: 0, fps: 15 });
});

test("a boost downgrade revokes the selected profile without disconnecting the call", async () => {
  const profile: ScreenProfile = { resolution: 1080, fps: 60, width: 1920, height: 1080 };
  const { source, pick, poll, picture } = screenSource(profile);
  exchange.mockResolvedValue({ ...connected, canShare: true, screenPerks: 3 });
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false, { resolution: 1080, fps: 60 });
  await vi.advanceTimersByTimeAsync(0);
  expect(pick.mock.calls[0][4]).toEqual({ resolution: 1080, fps: 60 });
  expect(useScreenShare.getState().profile).toEqual(profile);
  expect(poll).not.toHaveBeenCalled();
  goLive();
  await vi.advanceTimersByTimeAsync(0);
  expect(poll.mock.calls[0][1].profile).toEqual(profile);
  source.drain.mockReturnValueOnce(picture);
  await vi.advanceTimersByTimeAsync(16);
  expect(poll.mock.calls[1][1].frame).toEqual(picture);
  expect(poll.mock.calls[1][1].profile).toBeUndefined();
  exchange.mockResolvedValue({ ...connected, canShare: true, screenPerks: 1 });
  await vi.advanceTimersByTimeAsync(100);
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(useScreenShare.getState().phase).toBe("idle");
  expect(active()?.canShare).toBe(true);
  expect(DiscordService.stopSharing).toHaveBeenCalledOnce();
});

test("navigation cancels a preview but leaves a confirmed share running", async () => {
  const { pick, poll } = screenSource();
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  navigate("/channels/@me/10");
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(poll).not.toHaveBeenCalled();
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  navigate("/channels/@me");
  await vi.advanceTimersByTimeAsync(30);
  expect(useScreenShare.getState().phase).toBe("connected");
  expect(pick.mock.calls[1][0].aborted).toBe(false);
});

test("clipping waits for self stream acknowledgement and retires the source on pause, loss of viewers or stop", async () => {
  const { poll } = screenSource();
  const self = await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  await vi.advanceTimersByTimeAsync(30);
  const source = () => useClipCapture.getState().source;
  expect(source()).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...self, self_stream: true });
  await vi.advanceTimersByTimeAsync(30);
  const first = source();
  expect(first).toMatchObject({ account: "1", callId: "active" });
  toggleShareControl("pause");
  expect(source()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(0);
  toggleShareControl("pause");
  await vi.advanceTimersByTimeAsync(30);
  expect(source()).toBeDefined();
  expect(source()).not.toBe(first);
  poll.mockResolvedValueOnce({ phase: "connected", quality: 0 });
  await vi.advanceTimersByTimeAsync(30);
  expect(source()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(100);
  expect(source()).toBeDefined();
  stopSharing();
  expect(source()).toBeUndefined();
});

test("the picker can return video only even with sound requested", async () => {
  const { source, poll } = screenSource();
  source.stream.getAudioTracks = () => [];
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(useScreenShare.getState().sound).toBeUndefined();
  goLive();
  toggleShareControl("sound");
  await vi.advanceTimersByTimeAsync(30);
  expect(openScreenAudio).not.toHaveBeenCalled();
  expect(poll.mock.calls.at(-1)?.[1].audio).toBeFalsy();
  expect(useScreenShare.getState().phase).toBe("connected");
});

test("a running stream announces another quality once and keeps the old one after a failure", async () => {
  const { source, poll } = screenSource();
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  await vi.advanceTimersByTimeAsync(20);
  poll.mockClear();
  await changeScreenQuality({ resolution: 1440, fps: 60 });
  expect(source.changeQuality).not.toHaveBeenCalled();
  await changeScreenQuality({ resolution: 720, fps: 15 });
  await vi.advanceTimersByTimeAsync(300);
  expect(poll.mock.calls.map(([, input]) => input.profile?.fps).filter(Boolean)).toEqual([15]);
  expect(useScreenShare.getState().profile?.fps).toBe(15);
  source.changeQuality.mockRejectedValueOnce(new DOMException("No", "OverconstrainedError"));
  await changeScreenQuality({ resolution: 720, fps: 30 });
  expect(useScreenShare.getState()).toMatchObject({ phase: "connected", profile: { fps: 15 } });
});

test("screen sound waits for confirmation, follows stream controls and stops on track loss", async () => {
  const { source, poll, pick } = screenSource();
  const track = Object.assign(new EventTarget(), { kind: "audio", enabled: false, readyState: "live" }) as MediaStreamAudioTrack;
  source.stream.getAudioTracks = () => [track];
  const audio = { setEnabled: vi.fn(), drain: vi.fn(() => ["AQI="]) };
  vi.mocked(openScreenAudio).mockResolvedValue(audio);
  await guildCall();
  grantStream(lounge.id);
  selectScreen(lounge.id);
  chooseScreenSource(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(pick.mock.calls[0][3]).toBe(true);
  expect(openScreenAudio).not.toHaveBeenCalled();
  expect(useScreenShare.getState().sound).toBe("on");
  poll.mockResolvedValueOnce({ phase: "securing", quality: 0 });
  goLive();
  await vi.advanceTimersByTimeAsync(0);
  expect(track.enabled).toBe(false);
  expect(audio.drain).not.toHaveBeenCalled();
  expect(poll.mock.calls[0][1].audio).toBe(true);
  await vi.advanceTimersByTimeAsync(100);
  expect(track.enabled).toBe(true);
  toggleVoiceMute();
  await vi.advanceTimersByTimeAsync(20);
  expect(poll.mock.calls.at(-1)?.[1].packets).toEqual(["AQI="]);
  expect(exchange.mock.calls.at(-1)?.[4]).toEqual([]);
  toggleShareControl("sound");
  expect(track.enabled).toBe(false);
  await vi.advanceTimersByTimeAsync(30);
  expect(poll.mock.calls.at(-1)?.[1].packets).toBeUndefined();
  toggleShareControl("sound");
  await vi.advanceTimersByTimeAsync(0);
  expect(track.enabled).toBe(true);
  toggleShareControl("pause");
  expect(audio.setEnabled).toHaveBeenLastCalledWith(false);
  expect(track.enabled).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  toggleShareControl("pause");
  await vi.advanceTimersByTimeAsync(0);
  expect(track.enabled).toBe(true);
  track.dispatchEvent(new Event("ended"));
  expect(vi.mocked(openScreenAudio).mock.calls[0][1].aborted).toBe(true);
  expect(useScreenShare.getState().phase).toBe("idle");
  expect(active()?.phase).toBe("connected");
});

test("a synchronous stream stop cannot cancel the move to the audience", async () => {
  const { pick } = screenSource();
  exchange.mockResolvedValue({ ...withVideo, canShare: true });
  const self = await guildCall(liveStage);
  emit("GUILD_UPDATE", { id: "100", max_stage_video_channel_users: 50 });
  grantStream(liveStage.id);
  const speaker = { ...self, suppress: false };
  emit("VOICE_STATE_UPDATE", speaker);
  await vi.advanceTimersByTimeAsync(20);
  toggleVoiceMute();
  selectScreen(liveStage.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  const sharing = { ...speaker, self_mute: false, self_stream: true };
  emit("VOICE_STATE_UPDATE", sharing);
  vi.mocked(DiscordService.stopSharing).mockImplementation(async () => {
    emit("VOICE_STATE_UPDATE", { ...sharing, self_stream: false });
  });
  vi.mocked(DiscordService.request).mockResolvedValue({ status: 204, body: null });
  await returnToAudience(stage, sharing);
  expect(DiscordService.request).toHaveBeenCalledWith("PATCH", "/guilds/100/voice-states/@me", null,
    { channel_id: liveStage.id, suppress: true, self_video: false, self_stream: false });
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(useScreenShare.getState().phase).toBe("idle");
  expect(active()?.stageMuted).toBe(true);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(leave).not.toHaveBeenCalled();
});

test("a late quality response cannot send pictures during pause or after permission loss", async () => {
  const { source, pick, poll, picture } = screenSource();
  const { owner } = await startShare();
  grantStream(lounge.id);
  watchStream(lounge.id, owner);
  selectScreen(lounge.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  poll.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ phase: "connected", quality: 100 }), 10)));
  goLive();
  const { share } = poll.mock.calls[0][1];
  toggleShareControl("pause");
  await vi.advanceTimersByTimeAsync(20);
  expect(source.setQuality).not.toHaveBeenCalledWith(100);
  expect(poll).toHaveBeenLastCalledWith("active", { share, paused: true, frame: undefined });
  toggleShareControl("pause");
  await vi.advanceTimersByTimeAsync(0);
  expect(source.setQuality).toHaveBeenLastCalledWith(100);
  source.drain.mockReturnValueOnce(picture);
  await vi.advanceTimersByTimeAsync(30);
  expect(poll).toHaveBeenLastCalledWith("active", { share, paused: false, frame: picture });
  emit("CHANNEL_UPDATE", { id: lounge.id, permission_overwrites: [] });
  grantStream(lounge.id);
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(DiscordService.stopSharing).toHaveBeenCalledWith("active", share);
  const calls = poll.mock.calls.length;
  await vi.advanceTimersByTimeAsync(100);
  expect(poll).toHaveBeenCalledTimes(calls);
  expect(useScreenShare.getState().phase).toBe("idle");
  expect(useWatching.getState().streams[0]?.ownerId).toBe(owner.user_id);
  expect(active()?.phase).toBe("connected");
});

test("a Stage demotion in a batch releases the screen and requires fresh selection", async () => {
  const { pick, poll } = screenSource();
  const self = await guildCall(liveStage);
  emit("GUILD_UPDATE", { id: "100", max_stage_video_channel_users: 50 });
  grantStream(liveStage.id);
  selectScreen(liveStage.id);
  expect(pick).not.toHaveBeenCalled();
  const speaker = { ...self, suppress: false };
  emit("VOICE_STATE_UPDATE", speaker);
  await vi.advanceTimersByTimeAsync(20);
  selectScreen(liveStage.id);
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [self, speaker] });
  await vi.advanceTimersByTimeAsync(100);
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(useScreenShare.getState().phase).toBe("idle");
  expect(poll).toHaveBeenCalledOnce();
  expect(active()?.stageMuted).toBe(true);
});

test("an account change discards an in-flight private broadcast response", async () => {
  const { pick, source, poll } = screenSource();
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { user_id: "1", channel_id: "10", session_id: "here" });
  selectScreen("10");
  chooseScreenSource(false);
  await vi.advanceTimersByTimeAsync(0);
  goLive();
  emit("LOGOUT", null);
  await vi.advanceTimersByTimeAsync(100);
  expect(poll).toHaveBeenCalledOnce();
  expect(source.setQuality).not.toHaveBeenCalled();
  expect(pick.mock.calls[0][0].aborted).toBe(true);
  expect(useScreenShare.getState().phase).toBe("idle");
});

function trackSounds() {
  const tones: string[] = [];
  const loops = new Set<string>();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("Audio", class {
    loop = false;
    constructor(private src: string) {}
    async play() {
      if (this.loop) loops.add(this.src);
      else tones.push(this.src);
    }
    pause() { loops.delete(this.src); }
    removeAttribute() {}
    load() {}
  });
  return { tones, loops, stop: watchVoiceAlerts() };
}

test("Push to Mute plays paired cues and honors the mute and unmute sound settings", async () => {
  const { tones, stop } = trackSounds();
  const { mute, release } = talkKeys();
  try {
    startVoice(dm(), "start");
    await vi.advanceTimersByTimeAsync(0);
    setNotificationSettings({ disabledSounds: ["mute"] });
    mute();
    expect(tones).toEqual([]);
    release();
    expect(tones).toHaveLength(1);
    setNotificationSettings({ disabledSounds: ["unmute"] });
    mute();
    release();
    expect(tones).toHaveLength(2);
    expect(tones[0]).not.toBe(tones[1]);
  } finally {
    setNotificationSettings({ disabledSounds: [] });
    stop();
  }
});

test("outgoing audio follows this call, sound controls and the first answering peer", async () => {
  const { loops, stop } = trackSounds();
  const stream = useStreamerMode.getState();
  try {
    startVoice(dm(), "start");
    await vi.advanceTimersByTimeAsync(0);
    const call = { channel_id: "10", message_id: "22" };
    emit("CALL_CREATE", { ...call, ongoing_rings: { "2": {} } });
    expect(loops.size).toBe(0);
    emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "1", session_id: "here" });
    expect(loops.size).toBe(1);
    setNotificationSettings({ disabledSounds: [RING_SOUND] });
    expect(loops.size).toBe(1);
    setNotificationSettings({ disabledSounds: [OUTGOING_RING_SOUND] });
    expect(loops.size).toBe(0);
    setNotificationSettings({ disabledSounds: [] });
    expect(loops.size).toBe(1);
    useAudio.setState({ deafened: true });
    expect(loops.size).toBe(0);
    useAudio.setState({ deafened: false });
    expect(loops.size).toBe(1);
    useStreamerMode.setState({ enabled: true, disableSounds: true });
    expect(loops.size).toBe(0);
    useStreamerMode.setState({ enabled: false });
    expect(loops.size).toBe(1);
    emit("CALL_UPDATE", { ...call, ongoing_rings: { "2": null }, ringing: ["2"] });
    expect(loops.size).toBe(0);
    emit("CALL_UPDATE", { ...call, ringing: ["2"] });
    emit("CALL_UPDATE", { ...call, region: "eu" });
    expect(loops.size).toBe(1);
    emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "2", session_id: "peer" });
    expect(loops.size).toBe(0);
  } finally {
    stop();
    useStreamerMode.setState(stream, true);
  }
});

test("hanging up silences the outgoing ring even before the gateway confirms", async () => {
  const { loops, stop } = trackSounds();
  try {
    startVoice(dm(), "start");
    await vi.advanceTimersByTimeAsync(0);
    emit("CALL_CREATE", { channel_id: "10", ringing: ["2"], voice_states: [{ channel_id: "10", user_id: "1", session_id: "here" }] });
    expect(loops.size).toBe(1);
    leaveVoice();
    expect(loops.size).toBe(0);
  } finally {
    stop();
  }
});

test("voice cues follow local mute, peer counts, room moves and teardown", async () => {
  const { tones, stop } = trackSounds();
  try {
    const self = await guildCall();
    const peer = { ...self, user_id: "2", session_id: "peer" };
    expect(tones).toHaveLength(1);
    emit("VOICE_STATE_UPDATE", peer);
    expect(tones).toEqual([tones[0], tones[0]]);
    emit("VOICE_STATE_UPDATE", { ...peer, self_mute: true });
    emit("VOICE_STATE_UPDATE", { ...peer, channel_id: null });
    expect(tones).toHaveLength(3);
    expect(tones[2]).not.toBe(tones[0]);
    setNotificationSettings({ disabledSounds: ["user_join", "mute"] });
    emit("VOICE_STATE_UPDATE", peer);
    toggleVoiceMute();
    expect(tones).toHaveLength(3);
    toggleVoiceMute();
    useAudio.setState({ deafened: true });
    useAudio.setState({ deafened: false });
    emit("VOICE_STATE_UPDATE", { ...self, channel_id: meeting.id });
    leaveVoice();
    expect(new Set(tones).size).toBe(7);
  } finally {
    stop();
  }
  const count = tones.length;
  toggleVoiceMute();
  useAudio.setState({ deafened: true });
  expect(tones).toHaveLength(count);
});

test("stream cues distinguish a broadcast from a watch and silence ambiguous viewer changes", async () => {
  const { tones, stop } = trackSounds();
  try {
    const { owner, poll } = await startShare();
    const peer = { ...owner, user_id: "3", session_id: "second", self_stream: false };
    emit("VOICE_STATE_UPDATE", peer);
    expect(tones).toEqual([soundURL("user_join"), soundURL("stream_started"), soundURL("user_join")]);
    tones.length = 0;
    poll.mockResolvedValueOnce({ phase: "connected", viewerIds: ["1", "3"] });
    watchStream(lounge.id, owner);
    await vi.advanceTimersByTimeAsync(0);
    poll.mockResolvedValueOnce({ phase: "connected", viewerIds: ["1"] });
    await vi.advanceTimersByTimeAsync(20);
    poll.mockResolvedValueOnce({ phase: "connected", viewerIds: ["3"] });
    await vi.advanceTimersByTimeAsync(20);
    expect(tones).toEqual([soundURL("stream_user_left"), soundURL("stream_user_joined")]);
    const second = { ...peer, self_stream: true };
    emit("VOICE_STATE_UPDATE", second);
    watchStream(lounge.id, second, true);
    await vi.advanceTimersByTimeAsync(0);
    tones.length = 0;
    poll.mockResolvedValue({ phase: "connected", viewerIds: ["1"] });
    await vi.advanceTimersByTimeAsync(40);
    stopWatching(useWatching.getState().streams[1].watch);
    emit("VOICE_STATE_UPDATE", peer);
    expect(tones).toEqual([]);
    emit("VOICE_STATE_UPDATE", { ...owner, self_stream: false });
    expect(tones).toEqual([soundURL("stream_ended")]);
  } finally { stop(); }
});

test("stream viewer sounds use the previous audience size and prefer my broadcast over concurrent watches", async () => {
  const { tones, stop } = trackSounds();
  try {
    const { owner } = await startShare();
    watchStream(lounge.id, owner);
    await vi.advanceTimersByTimeAsync(0);
    const viewers = (count: number) => new Map(Array.from({ length: count }, (_, n) => [String(2 + n), `viewer-${n}`]));
    useScreenShare.setState({ phase: "connected", channelId: lounge.id, viewers: viewers(25) });
    tones.length = 0;
    useScreenShare.setState({ viewers: viewers(26) });
    useScreenShare.setState({ viewers: viewers(25) });
    useScreenShare.setState({ viewers: viewers(24) });
    useScreenShare.setState({ phase: "connecting", viewers: undefined });
    useScreenShare.setState({ phase: "connected", viewers: viewers(25) });
    expect(tones).toEqual([soundURL("stream_user_joined"), soundURL("stream_user_left")]);
  } finally {
    stop();
    useScreenShare.setState(useScreenShare.getInitialState(), true);
  }
});

test("only actual camera transitions in a call play alerts, respecting saved choices and Streamer Mode", async () => {
  const { tones, stop } = trackSounds();
  const mode = useStreamerMode.getState();
  try {
    await guildCall();
    tones.length = 0;
    useLiveVoice.setState({ camera: "pending" });
    useLiveVoice.setState({ camera: "off" });
    useLiveVoice.setState({ camera: "on" });
    useLiveVoice.setState({ camera: "on" });
    useLiveVoice.setState({ camera: "unavailable" });
    setNotificationSettings({ disabledSounds: ["camera_on"] });
    useLiveVoice.setState({ camera: "on" });
    useStreamerMode.setState({ enabled: true, disableSounds: true });
    useLiveVoice.setState({ camera: "off" });
    expect(tones).toEqual([soundURL("camera_on"), soundURL("camera_off")]);
  } finally {
    stop();
    useStreamerMode.setState(mode, true);
  }
});

test("activity alerts follow the current room and count distinct people on my joined instance", async () => {
  const { tones, stop } = trackSounds();
  try {
    await guildCall();
    tones.length = 0;
    const me = { user_id: "1", session_id: "here" }, peer = { user_id: "2", session_id: "other" };
    const update = (participants: (typeof me)[], channel = lounge) => emit("EMBEDDED_ACTIVITY_UPDATE_V2", {
      application_id: "22", launch_id: "started", composite_instance_id: "test:launch",
      location: { id: channel.id, channel_id: channel.id, guild_id: channel.guild_id, kind: "gc" }, participants,
      content_classification: { loaded: true },
    });
    update([peer], meeting);
    update([peer]);
    update([peer, { ...me, session_id: "mobile" }]);
    update([peer, me]);
    update([peer, { ...peer, session_id: "phone" }, me]);
    update([me]);
    update([]);
    expect(tones).toEqual([soundURL("activity_launch"), soundURL("activity_user_join"), soundURL("activity_user_left"), soundURL("activity_end")]);
    setNotificationSettings({ disableAllSounds: true });
    update([me]);
    emit("LOGOUT", null);
    const count = tones.length;
    update([me, peer]);
    expect(tones).toHaveLength(count);
  } finally { stop(); }
});
test("a Stage invitation plays once, without ordinary join and leave sounds", async () => {
  const { tones, stop } = trackSounds();
  try {
    const state = await guildCall(liveStage);
    expect(tones).toEqual([]);
    const invited = { ...state, suppress: false, request_to_speak_timestamp: "2026-03-05T00:00:00Z" };
    emit("VOICE_STATE_UPDATE", invited);
    emit("VOICE_STATE_UPDATE", invited);
    emit("VOICE_STATE_UPDATE", { ...invited, user_id: "2", session_id: "peer" });
    leaveVoice();
    expect(tones).toHaveLength(1);
  } finally {
    stop();
  }
});

const micTag = { id: "501", name: "No Mic", moderated: false, emoji_id: null, emoji_name: null };
const forum: Channel = { id: "500", guild_id: "100", type: ChannelType.GUILD_FORUM, flags: GAME_INVITES, available_tags: [micTag] };
const metadata = { archived: false, locked: true, auto_archive_duration: 60, archive_timestamp: "2026-03-05T00:00:00Z" };
const post: Channel = {
  id: "502", guild_id: "100", parent_id: forum.id, type: ChannelType.PUBLIC_THREAD, thread_metadata: metadata, user_limit: 1,
};

function addGamePost() {
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", roles: [] });
  emit("CHANNEL_CREATE", forum);
  emit("THREAD_CREATE", post);
}

test("only explicit LFG joins follow the current forum and exact No Mic tag definition", () => {
  voiceRooms();
  addGamePost();
  const request = voiceJoinRequest(post.id);
  expect(request?.()?.channel.id).toBe(post.id);
  expect(voiceDestination(post.id)).toBeUndefined();
  const previous = useKeybinds.getState();
  try {
    useKeybinds.setState([{ action: "switchVoice", shortcut: "F8", channelId: post.id, enabled: true }], true);
    expect(voiceShortcut("F8")).toBeUndefined();
  } finally {
    useKeybinds.setState(previous, true);
  }
  emit("THREAD_UPDATE", { id: post.id, applied_tags: ["503"] });
  emit("CHANNEL_UPDATE", { id: forum.id, available_tags: [{ ...micTag, id: "503", name: "no mic" }] });
  expect(request?.()?.channel.id).toBe(post.id);
  emit("CHANNEL_UPDATE", { id: forum.id, available_tags: [micTag, { ...micTag, id: "503" }] });
  expect(request?.()).toBeUndefined();
  expect(canJoinCall(post)).toBe(false);
  for (const type of [ChannelType.PRIVATE_THREAD, ChannelType.MEDIA_THREAD, ChannelType.ANNOUNCEMENT_THREAD]) {
    expect(gameThreadVoice({ ...post, type }, forum)).toBe(false);
  }
  for (const parent of [undefined, { ...forum, type: ChannelType.GUILD_MEDIA }, { ...forum, flags: 0 }, { ...forum, guild_id: "101" }]) {
    expect(gameThreadVoice(post, parent)).toBe(false);
  }
});

test("LFG requires metadata and a live member; only archived, unlocked posts need both send grants", () => {
  voiceRooms();
  emit("CHANNEL_CREATE", forum);
  emit("THREAD_CREATE", post);
  expect(canJoinCall(post)).toBe(false);
  const member = { guild_id: "100", user_id: "1", roles: [] };
  for (const extra of [{ flags: 16 }, { pending: true }, { communication_disabled_until: "2099-12-01T12:00:00Z" }]) {
    emit("GUILD_MEMBER_UPDATE", { ...member, pending: false, flags: 0, ...extra });
    expect(canJoinCall(post)).toBe(false);
  }
  emit("GUILD_MEMBER_UPDATE", { ...member, communication_disabled_until: null });
  expect(canJoinCall(post)).toBe(true);
  emit("THREAD_UPDATE", { id: post.id, thread_metadata: undefined });
  expect(canJoinCall(post)).toBe(false);
  emit("THREAD_UPDATE", { id: post.id, thread_metadata: { ...metadata, archived: true, locked: false } });
  const allow = (bits: bigint) => emit("CHANNEL_UPDATE", {
    id: forum.id, permission_overwrites: [{ id: "1", type: 1, allow: String(bits), deny: "0" }],
  });
  for (const bit of [Permissions.SEND_MESSAGES, Permissions.SEND_MESSAGES_IN_THREADS]) {
    allow(bit);
    expect(canJoinCall(post)).toBe(false);
  }
  allow(Permissions.SEND_MESSAGES | Permissions.SEND_MESSAGES_IN_THREADS);
  expect(canJoinCall(post)).toBe(true);
  emit("THREAD_UPDATE", { id: post.id, thread_metadata: { ...metadata, archived: true } });
  expect(canJoinCall(post)).toBe(false);
});

test.each(["No Mic", "connect", "member", "verification", "age", "session"])("a full active LFG call ends on loss of %s access", async (reason) => {
  voiceRooms();
  addGamePost();
  startVoice(post, "join");
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls).toEqual([["1", post.id, "join", null, false, false]]);
  const self = { guild_id: "100", channel_id: post.id, user_id: "1", session_id: "here" };
  emit("VOICE_STATE_UPDATE", self);
  expect(active()).toMatchObject({ channelId: post.id, phase: "connected" });
  expect(voiceJoinRequest(post.id)).toBeUndefined();
  switch (reason) {
    case "No Mic": emit("THREAD_UPDATE", { id: post.id, applied_tags: [micTag.id] }); break;
    case "connect": emit("CHANNEL_UPDATE", { id: forum.id, permission_overwrites: [{ id: "100", allow: "0", deny: String(Permissions.CONNECT) }] }); break;
    case "member": emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "1" } }); break;
    case "verification": emit("GUILD_UPDATE", { id: "100", verification_role_id: "123" }); break;
    case "age": emit("CHANNEL_UPDATE", { id: forum.id, nsfw: true }); break;
    case "session": emit("VOICE_STATE_UPDATE", { ...self, session_id: "elsewhere" }); break;
  }
  expect(active()).toBeNull();
  expect(leave.mock.calls).toEqual([["active"]]);
});

test("an LFG voice move in and out requires fresh approval for a replacement call in the same room", async () => {
  const source = await guildCall();
  addGamePost();
  const stale = voiceJoinRequest(post.id);
  expect(stale?.()?.source).toEqual(source);
  const into = switchVoice(source, post);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await into;
  await vi.advanceTimersByTimeAsync(0);
  const here = { ...source, channel_id: post.id };
  emit("VOICE_STATE_UPDATE", here);
  expect(voiceJoinRequest(lounge.id)?.()?.source).toEqual(here);
  expect(getPath()).toBe(`/channels/100/${post.id}`);
  const out = switchVoice(here, lounge);
  emit("VOICE_STATE_UPDATE", { ...here, channel_id: null });
  await out;
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", source);
  expect(getPath()).toBe(`/channels/100/${lounge.id}`);
  expect(voiceJoinRequest(post.id)?.()?.channel.id).toBe(post.id);
  expect(stale?.()).toBeUndefined();
});

test("a game post cannot change forums while a voice join is opening devices", async () => {
  voiceRooms();
  addGamePost();
  const pending = voiceJoinRequest(post.id);
  startVoice(post, "join");
  emit("CHANNEL_CREATE", { ...forum, id: "504" });
  emit("THREAD_UPDATE", { id: post.id, parent_id: "504" });
  await vi.advanceTimersByTimeAsync(0);
  expect(pending?.()).toBeUndefined();
  expect(active()).toBeNull();
  expect(join).not.toHaveBeenCalled();
});

test("voice shortcuts browse the current server and search joinable channels across servers", () => {
  voiceRooms();
  emit("GUILD_CREATE", {
    id: "400", name: "Remote", owner_id: "9", roles: [{ id: "400", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
    channels: [
      { id: "401", type: ChannelType.GUILD_CATEGORY, name: "Music" },
      { id: "402", type: ChannelType.GUILD_VOICE, name: "Concert", parent_id: "401" },
      { id: "403", type: ChannelType.GUILD_TEXT, name: "Concert" },
      { id: "404", type: ChannelType.GUILD_VOICE, name: "Concert", permission_overwrites: [{ id: "400", deny: String(Permissions.CONNECT), allow: "0" }] },
    ],
  });
  const ids = (guild: string | null, query: string) => voiceDestinations(guild, query).map((c) => c.id);
  expect(ids(null, "")).toEqual([]);
  expect(ids("400", "")).toEqual(["402"]);
  expect(ids("100", "")).toContain(liveStage.id);
  expect(ids("100", "  concert MUSIC  rem ")).toEqual(["402"]);
  emit("GUILD_DELETE", { id: "400", unavailable: true });
  expect(ids(null, "concert")).toEqual([]);
});

test("Quick Switcher joins are tied to the selected guild channel, live Stage and session", () => {
  voiceRooms();
  expect(voiceJoinRequest("10")).toBeUndefined();
  const concert = voiceJoinRequest(liveStage.id);
  expect(concert?.()).toMatchObject({ channel: { id: liveStage.id }, stageId: stage.id });
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "301" });
  expect(concert?.()).toBeUndefined();
  const room = voiceJoinRequest(meeting.id);
  expect(room?.()?.channel.id).toBe(meeting.id);
  emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [{ id: "100", deny: String(Permissions.CONNECT), allow: "0" }] });
  expect(room?.()).toBeUndefined();
  const other = voiceJoinRequest(lounge.id);
  expect(other?.()?.channel.id).toBe(lounge.id);
  emit("LOGOUT", null);
  expect(other?.()).toBeUndefined();
});

test("a queued voice shortcut never joins a DM, a replacement Stage or a different binding", () => {
  voiceRooms();
  const bind = (channelId: string) => useKeybinds.setState([{ action: "switchVoice", shortcut: "F7", channelId, enabled: true }], true);
  bind("10");
  expect(voiceShortcut("F7")).toBeUndefined();
  bind(liveStage.id);
  const old = voiceShortcut("F7");
  expect(old?.()).toMatchObject({ channel: { id: liveStage.id }, stageId: stage.id });
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "301" });
  expect(old?.()).toBeUndefined();
  emit("STAGE_INSTANCE_DELETE", { ...stage, id: "301" });
  expect(voiceShortcut("F7")?.()).toMatchObject({ stageId: liveStage.id });
  bind(meeting.id);
  const pending = voiceShortcut("F7");
  expect(pending?.()?.channel.id).toBe(meeting.id);
  bind(lounge.id);
  expect(pending?.()).toBeUndefined();
});

test("changing call state or losing Connect invalidates a voice shortcut before confirmation", async () => {
  const source = await guildCall();
  useKeybinds.setState([{ action: "switchVoice", shortcut: "F8", channelId: meeting.id, enabled: true }], true);
  const move = voiceShortcut("F8");
  expect(move?.()).toMatchObject({ channel: { id: meeting.id }, source });
  emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [{ id: "100", deny: String(Permissions.CONNECT), allow: "0" }] });
  expect(move?.()).toBeUndefined();
  expect(voiceShortcut("F8")).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [] });
  const second = voiceShortcut("F8");
  expect(second?.()?.channel.id).toBe(meeting.id);
  emit("VOICE_STATE_UPDATE", { ...source, session_id: "other" });
  expect(second?.()).toBeUndefined();
  expect(voiceShortcut("F8")).toBeUndefined();
});

test("a direct join checks the latest user limit before opening devices and again before joining", async () => {
  voiceRooms();
  const other = { guild_id: "100", channel_id: meeting.id, user_id: "2", session_id: "other" };
  emit("VOICE_STATE_UPDATE", other);
  startVoice({ ...meeting, user_limit: 0 }, "join");
  expect(openVoiceAudio).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", { ...other, channel_id: null });
  startVoice(meeting, "join");
  emit("VOICE_STATE_UPDATE", other);
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.mocked(openVoiceAudio).mock.calls[0][0].aborted).toBe(true);
  expect(join).not.toHaveBeenCalled();
  expect(active()).toBeNull();
});

test.each([ChannelType.DM, ChannelType.GROUP_DM])(
  "a local private call (type %s) can switch to guild voice without reopening the mic or carrying over video", async type => {
    await regionCall(type);
    voiceRooms();
    useKeybinds.setState([{ action: "switchVoice", shortcut: "F8", channelId: meeting.id, enabled: true }], true);
    const self = { user_id: "1", session_id: "here", channel_id: "10", self_mute: true, self_video: true };
    emit("VOICE_STATE_UPDATE", self);
    const request = voiceShortcut("F8");
    const target = request?.();
    expect(target?.source).toMatchObject(self);
    if (!target?.source) throw new Error("Missing private call");
    const moving = switchVoice(target.source, target.channel);
    await vi.advanceTimersByTimeAsync(0);
    expect(join).toHaveBeenCalledOnce();
    expect(leave).toHaveBeenCalledExactlyOnceWith("active");
    emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
    emit("CALL_DELETE", { channel_id: "10" });
    await moving;
    expect(join).toHaveBeenLastCalledWith("1", meeting.id, "join", null, true, false);
    expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
    expect(openCamera).not.toHaveBeenCalled();
    expect(getPath()).toBe("/channels/100/202");
    expect(request?.()).toBeUndefined();
  },
);

test.each(["replacement", "device", "another session", "login", "lost access", "destination"])(
  "a private-call transfer approval cannot survive %s", async reason => {
    await regionCall();
    voiceRooms();
    const request = voiceJoinRequest(meeting.id);
    const source = request?.()?.source;
    if (!source) throw new Error("Missing private call");
    switch (reason) {
      case "replacement":
        emit("CALL_UPDATE", { channel_id: "10", message_id: "21" });
        emit("VOICE_STATE_UPDATE", source);
        break;
      case "device": emit("VOICE_STATE_UPDATE", { ...source, session_id: "other" }); break;
      case "another session": emit("VOICE_STATE_UPDATE", { ...source, session_id: "other", guild_id: "100", channel_id: lounge.id }); break;
      case "login": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" }); break;
      case "lost access": emit("RELATIONSHIP_ADD", { type: 2, id: "2", user_id: "2" }); break;
      case "destination": emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [{ id: "100", deny: String(Permissions.CONNECT), allow: "0" }] }); break;
    }
    expect(request?.()).toBeUndefined();
    await expect(switchVoice(source, meeting)).rejects.toThrow();
    expect(leave).not.toHaveBeenCalled();
    expect(active()?.channelId).toBe("10");
  },
);

test.each(["device", "call", "login"])("a replacement %s during release cancels private call to Stage transfer", async reason => {
  await regionCall();
  voiceRooms();
  const target = voiceJoinRequest(liveStage.id)?.();
  if (!target?.source) throw new Error("Missing Stage transfer");
  const moving = switchVoice(target.source, target.channel, { stageId: target.stageId });
  if (reason === "device") emit("VOICE_STATE_UPDATE", { ...target.source, session_id: "elsewhere" });
  if (reason === "call") emit("CALL_UPDATE", { channel_id: "10", message_id: "30" });
  if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  emit("CALL_DELETE", { channel_id: "10" });
  await expect(moving).rejects.toThrow();
  expect(join).toHaveBeenCalledOnce();
  expect(getPath()).toBe("/channels/@me");
});

test.each(["early", "late"])("an outgoing DM can transfer after an %s CALL_CREATE, not before or after a replacement", async order => {
  voiceRooms();
  const created = () => emit("CALL_CREATE", { channel_id: "10", message_id: "20" });
  if (order === "early") join.mockImplementationOnce(async () => { created(); return "active"; });
  startVoice(dm(), "startSilent");
  await vi.advanceTimersByTimeAsync(0);
  const own = { user_id: "1", session_id: "here", channel_id: "10" };
  emit("VOICE_STATE_UPDATE", own);
  if (order === "late") {
    expect(voiceJoinRequest(meeting.id)).toBeUndefined();
    created();
  }
  expect(voiceJoinRequest(meeting.id)?.()?.source).toMatchObject(own);
  emit("CALL_CREATE", { channel_id: "10", message_id: "30", voice_states: [own] });
  expect(voiceJoinRequest(meeting.id)).toBeUndefined();
  expect(leave).not.toHaveBeenCalled();
});

test.each(["auth", "access", "peers"])("a change to %s while the guild join is pending releases the late connection", async reason => {
  await regionCall();
  voiceRooms();
  join.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve("next"), 50)));
  const source = voiceJoinRequest(meeting.id)?.()?.source;
  if (!source) throw new Error("Missing private call");
  const moving = switchVoice(source, meeting);
  emit("CALL_DELETE", { channel_id: "10" });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).toHaveBeenCalledTimes(2);
  if (reason === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (reason === "access") emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [{ id: "100", deny: String(Permissions.CONNECT), allow: "0" }] });
  if (reason === "peers") {
    emit("RELATIONSHIP_ADD", { type: 2, id: "2", user_id: "2" });
    emit("VOICE_STATE_UPDATE", { user_id: "2", guild_id: "100", channel_id: meeting.id, session_id: "peer" });
  }
  await expect(moving).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(50);
  expect(leave.mock.calls).toEqual([["active"], ["next"]]);
  expect(exchange).toHaveBeenCalledOnce();
  expect(getPath()).toBe("/channels/@me");
});

test.each(["accept", "join", "start", "startSilent"] as const)("a guild to DM %s keeps exactly the private intent, recipients and mute", async intent => {
  const self = await guildCall();
  const existing = intent === "accept" || intent === "join";
  if (existing) emit("CALL_CREATE", { ...ring, ringing: intent === "accept" ? ["1"] : [] });
  const request = privateCallRequest(dm(), intent, useVoiceStateStore.getState().rings[0]);
  if (!request?.switching) throw new Error("Missing private transfer");
  const accepted = vi.fn();
  useAudio.setState({ muted: true });
  request.connect({ accepted });
  request.connect({ camera: cameraRequest() });
  await vi.advanceTimersByTimeAsync(0);
  expect(leave.mock.calls).toEqual([["active"]]);
  expect(join).toHaveBeenCalledOnce();
  expect(accepted).not.toHaveBeenCalled();
  join.mockImplementationOnce(async () => {
    if (!existing) emit("CALL_CREATE", { channel_id: "10", message_id: "21" });
    emit("VOICE_STATE_UPDATE", { user_id: "1", session_id: "here", channel_id: "10" });
    return "new";
  });
  emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls.slice(1)).toEqual([["1", "10", intent, existing ? "20" : null, true, false]]);
  expect(exchange).toHaveBeenLastCalledWith("new", true, false, "off", [], null);
  expect(accepted).toHaveBeenCalledOnce();
  expect(active()?.channelId).toBe("10");
  expect(getPath()).toBe("/channels/@me");
  expect(openCamera).not.toHaveBeenCalled();
  expect(showToast).not.toHaveBeenCalled();
});

test("a private video answer uses the reviewed background only in the new call, after encryption", async () => {
  const open = vi.mocked(openCamera).mockResolvedValue({ stream: new EventTarget() as MediaStream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) });
  exchange.mockResolvedValue(withVideo);
  await regionCall();
  getCallVideo("10")?.toggle();
  await vi.advanceTimersByTimeAsync(0);
  expect(open).toHaveBeenCalledOnce();
  emit("CHANNEL_CREATE", { id: "11", type: ChannelType.GROUP_DM, recipient_ids: ["2", "3"] });
  emit("CALL_CREATE", { ...ring, channel_id: "11", message_id: "21" });
  const group = getChannel("11");
  if (!group) throw new Error("Missing group");
  const request = privateCallRequest(group, "accept", useVoiceStateStore.getState().rings[0]);
  if (!request) throw new Error("Missing incoming video call");
  applyBackground(0, false);
  expect(open.mock.calls[0][0].aborted).toBe(false);
  expect(open).toHaveBeenCalledOnce();
  exchange.mockResolvedValueOnce({ ...connected, phase: "securing" });
  request.connect({ camera: cameraRequest() });
  expect(open.mock.calls[0][0].aborted).toBe(true);
  emit("CALL_DELETE", { channel_id: "10" });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).toHaveBeenLastCalledWith("1", "11", "accept", "21", false, false);
  expect(open).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(100);
  expect(open).toHaveBeenCalledTimes(2);
  expect(open.mock.calls[1][3]).toBeTypeOf("function");
});

test("changing cameras while leaving cancels video even if the original selection is restored", async () => {
  const self = await guildCall();
  emit("CALL_CREATE", ring);
  const request = privateCallRequest(dm(), "accept", useVoiceStateStore.getState().rings[0]);
  if (!request) throw new Error("Missing incoming video call");
  exchange.mockResolvedValue(withVideo);
  request.connect({ camera: cameraRequest() });
  useAudio.setState({ videoinput: "desk" });
  useAudio.setState({ videoinput: "" });
  emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
  await vi.advanceTimersByTimeAsync(150);
  expect(active()?.channelId).toBe("10");
  expect(useLiveVoice.getState().camera).toBe("off");
  expect(openCamera).not.toHaveBeenCalled();
});

test("a system default and filter change while securing cannot replace the reviewed camera or remove its mask", async () => {
  const open = vi.mocked(openCamera).mockResolvedValue({ stream: new EventTarget() as MediaStream, drain: vi.fn(), setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) });
  exchange.mockResolvedValueOnce({ ...withVideo, phase: "securing" }).mockResolvedValue(withVideo);
  mergeSettingsLocal({ voiceAndVideo: { presetOption: 0 } });
  startVoice(dm(), "start", { camera: cameraRequest(undefined, "previewed") });
  await vi.advanceTimersByTimeAsync(0);
  expect(active()?.phase).toBe("securing");
  expect(open).not.toHaveBeenCalled();
  mergeSettingsLocal({ voiceAndVideo: { presetOption: null } });
  await vi.advanceTimersByTimeAsync(100);
  expect(active()?.phase).toBe("connected");
  expect(open).toHaveBeenCalledOnce();
  const [signal, , acquire, transform] = open.mock.calls[0];
  expect(transform).toBeTypeOf("function");
  if (!acquire) throw new Error("Missing camera source");
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [] }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  await acquire("video", signal, vi.fn());
  expect(getUserMedia).toHaveBeenCalledWith({ video: { deviceId: { exact: "previewed" } } });
});

test.each(["logout", "new ring", "blocked", "group change", "other device", "source replaced", "privacy"])(
  "an obsolete private invitation after %s cannot end the current call", async reason => {
    const self = await guildCall();
    emit("CALL_CREATE", ring);
    const alert = useVoiceStateStore.getState().rings[0];
    const request = privateCallRequest(dm(), "accept", alert);
    if (!request) throw new Error("Missing private request");
    switch (reason) {
      case "logout": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" }); break;
      case "new ring": emit("CALL_DELETE", ring); emit("CALL_CREATE", ring); break;
      case "blocked": emit("RELATIONSHIP_ADD", { id: "2", type: 2, user_id: "2" }); break;
      case "group change": emit("CHANNEL_UPDATE", { id: "10", type: ChannelType.GROUP_DM, recipient_ids: ["2"] }); break;
      case "other device": emit("VOICE_STATE_UPDATE", { ...self, session_id: "remote" }); break;
      case "source replaced":
        leaveVoice();
        emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
        await guildCall();
        leave.mockClear();
        break;
      case "privacy": mergeSettingsLocal({ notifications: { quietMode: true } }); break;
    }
    request.connect({ camera: cameraRequest() });
    expect(leave).not.toHaveBeenCalled();
    expect(active()?.channelId).toBe(lounge.id);
    expect(openCamera).not.toHaveBeenCalled();
  },
);

test.each(["call ended", "different message", "stopped ringing", "no access", "muted chat", "login", "roster"])(
  "private answer aborts while leaving after %s and never starts a new call", async reason => {
    emit("CHANNEL_CREATE", { id: "11", type: ChannelType.GROUP_DM, recipient_ids: ["2"] });
    const self = await guildCall(liveStage);
    emit("CALL_CREATE", { ...ring, channel_id: "11" });
    const group = getChannel("11");
    if (!group) throw new Error("Missing group");
    const request = privateCallRequest(group, "accept", useVoiceStateStore.getState().rings[0]);
    if (!request) throw new Error("Missing answer");
    request.connect({ camera: cameraRequest() });
    expect(leave).toHaveBeenCalledOnce();
    switch (reason) {
      case "call ended": emit("CALL_DELETE", { channel_id: "11" }); break;
      case "different message": emit("CALL_UPDATE", { ...ring, channel_id: "11", message_id: "22" }); break;
      case "stopped ringing": emit("CALL_UPDATE", { channel_id: "11", ringing: [] }); break;
      case "no access": emit("CHANNEL_DELETE", { id: "11" }); break;
      case "muted chat": emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [{ channel_id: "11", muted: true }] }); break;
      case "login": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" }); break;
      case "roster": emit("CHANNEL_RECIPIENT_ADD", { channel_id: "11", user: { id: "3" } }); break;
    }
    emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(join).toHaveBeenCalledOnce();
    expect(openCamera).not.toHaveBeenCalled();
    expect(active()).toBeNull();
    expect(showToast).toHaveBeenCalledOnce();
  },
);

test("a private transfer never rings a changed group or treats a new incoming call as an approved start", async () => {
  await guildCall();
  emit("CHANNEL_CREATE", { id: "11", type: ChannelType.GROUP_DM, recipient_ids: ["2"] });
  const group = getChannel("11");
  if (!group) throw new Error("Missing group");
  const start = privateCallRequest(group, "start");
  const silent = privateCallRequest(dm(), "startSilent");
  if (!start || !silent) throw new Error("Missing start");
  emit("CHANNEL_RECIPIENT_ADD", { channel_id: "11", user: { id: "3" } });
  emit("CALL_CREATE", ring);
  start.connect();
  silent.connect();
  expect(privateCallRequest(dm(), "join")).toBeUndefined();
  expect(privateCallRequest(dm(), "accept")).toBeUndefined();
  expect(privateCallRequest(group, "accept", useVoiceStateStore.getState().rings[0])).toBeUndefined();
  expect(privateCallRequest(lounge, "start")).toBeUndefined();
  expect(leave).not.toHaveBeenCalled();
});

test("a failed answer restores the same ring and releases a stale native reply without video or navigation", async () => {
  const self = await guildCall();
  emit("CALL_CREATE", ring);
  const alert = useVoiceStateStore.getState().rings[0];
  const request = privateCallRequest(dm(), "accept", alert);
  if (!request) throw new Error("Missing answer");
  const accepted = vi.fn();
  join.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve("late"), 50)));
  request.connect({ camera: cameraRequest(), accepted });
  emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
  await vi.advanceTimersByTimeAsync(0);
  expect(useVoiceStateStore.getState().rings[0].handled).toBe(true);
  leaveVoice();
  await vi.advanceTimersByTimeAsync(50);
  expect(useVoiceStateStore.getState().rings[0]).toBe(alert);
  expect(leave.mock.calls).toEqual([["active"], ["late"]]);
  expect(accepted).not.toHaveBeenCalled();
  expect(openCamera).not.toHaveBeenCalled();
});

test("a local move waits for the gateway exit and joins the selected live Stage as audience", async () => {
  const source = await guildCall();
  const moving = switchVoice({ ...source, guild_id: undefined }, liveStage, { stageId: stage.id });
  await vi.advanceTimersByTimeAsync(0);
  expect(leave.mock.calls).toEqual([["active"]]);
  expect(vi.mocked(openVoiceAudio).mock.calls[0][0].aborted).toBe(true);
  expect(join).toHaveBeenCalledOnce();
  expect(getPath()).toBe("/channels/@me");
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await moving;
  expect(join).toHaveBeenLastCalledWith("1", "200", "stage", stage.id, true, false);
  expect(active()).toMatchObject({ channelId: "200", stageMuted: true });
  expect(getPath()).toBe("/channels/100/200");
});

test("a sidebar switch from text preserves that chat through native acceptance", async () => {
  const source = await guildCall();
  emit("CHANNEL_CREATE", { id: "204", guild_id: "100", type: ChannelType.GUILD_TEXT });
  navigate("/channels/100/204");
  const moving = switchVoice(source, meeting, { background: true });
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await vi.advanceTimersByTimeAsync(0);
  await moving;
  expect(active()).toMatchObject({ channelId: meeting.id, phase: "connected" });
  expect(getPath()).toBe("/channels/100/204");
});

test.each(["pending", "role preview", "onboarding"])("a voice join can't outlive admission while opening audio: %s", async reason => {
  voiceRooms();
  emit("GUILD_UPDATE", { id: "100", features: ["COMMUNITY", "GUILD_ONBOARDING"] });
  const membership = { guild_id: "100", user: { id: "1", username: "local" }, roles: [], flags: 2, pending: false };
  emit("GUILD_MEMBER_ADD", membership);
  const request = voiceJoinRequest(lounge.id);
  expect(request?.()?.channel.id).toBe(lounge.id);
  startVoice(lounge, "join");
  expect(openVoiceAudio).toHaveBeenCalledOnce();
  if (reason === "role preview") useRolePreviewStore.setState({ byGuild: new Map([["100", { userId: "1", roleIds: [] }]]) });
  else emit("GUILD_MEMBER_UPDATE", { ...membership, pending: reason === "pending", flags: reason === "onboarding" ? 8 : 2 });
  await vi.advanceTimersByTimeAsync(0);
  expect(request?.()).toBeUndefined();
  expect(join).not.toHaveBeenCalled();
  expect(active()).toBeNull();
});


test("a gateway echo filling the last seat does not finish the move before native acceptance", async () => {
  const source = await guildCall();
  join.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve("next"), 50)));
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await vi.advanceTimersByTimeAsync(0);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: meeting.id });
  await vi.advanceTimersByTimeAsync(49);
  expect(getPath()).toBe("/channels/@me");
  await vi.advanceTimersByTimeAsync(1);
  await moving;
  expect(getPath()).toBe("/channels/100/202");
  expect(active()?.phase).toBe("connected");
});

test("a rejected native join leaves the previous route and reports the failure once", async () => {
  const source = await guildCall();
  join.mockRejectedValueOnce(new Error("private"));
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await expect(moving).rejects.toThrow("RTC Disconnected");
  expect(active()).toBeNull();
  expect(getPath()).toBe("/channels/@me");
  expect(showToast).not.toHaveBeenCalled();
});

test("a cancelled move releases a late native join without enabling media or changing routes", async () => {
  const source = await guildCall();
  join.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve("late"), 50)));
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await vi.advanceTimersByTimeAsync(0);
  leaveVoice();
  await expect(moving).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(50);
  expect(leave.mock.calls).toEqual([["active"], ["late"]]);
  expect(exchange).toHaveBeenCalledOnce();
  expect(getPath()).toBe("/channels/@me");
  expect(active()).toBeNull();
});

test("switching servers uses the destination guild and preserves a muted mic", async () => {
  const source = await guildCall();
  const remote = { ...meeting, guild_id: "101", id: "203" };
  emit("GUILD_CREATE", {
    id: remote.guild_id, owner_id: "9", roles: [{ id: remote.guild_id, permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
    channels: [remote],
  });
  useAudio.setState({ muted: true });
  const moving = switchVoice(source, remote);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await moving;
  expect(join).toHaveBeenLastCalledWith("1", remote.id, "join", null, true, false);
  expect(getPath()).toBe("/channels/101/203");
});

test("a stale Stage selection cannot release the source call to join a replacement", async () => {
  const source = await guildCall();
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "301" });
  await expect(switchVoice(source, liveStage, { stageId: stage.id })).rejects.toThrow();
  expect(leave).not.toHaveBeenCalled();
  expect(active()?.channelId).toBe(lounge.id);
});

test("an early Stage exit waits for release and never opens a suppressed microphone in regular voice", async () => {
  const source = await guildCall(liveStage);
  leave.mockImplementationOnce(() => new Promise<void>((resolve) => setTimeout(() => resolve(), 50)));
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await vi.advanceTimersByTimeAsync(49);
  expect(join).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  await moving;
  expect(join).toHaveBeenLastCalledWith("1", "202", "join", null, true, false);
  expect(exchange).toHaveBeenLastCalledWith("active", true, false, "off", [], null);
  expect(io.setEnabled).toHaveBeenLastCalledWith(false, true);
  expect(getPath()).toBe("/channels/100/202");
});

test.each(["self_mute", "mute", "suppress"])("a move respects a new %s restriction even before the next media update", async (flag) => {
  const source = await guildCall();
  emit("VOICE_STATE_UPDATE", { ...source, [flag]: true });
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await moving;
  expect(join).toHaveBeenLastCalledWith("1", meeting.id, "join", null, true, false);
  expect(useAudio.getState().muted).toBe(true);
});

test("a different user, stale menu, other session or non-guild target cannot release the local call", async () => {
  const source = await guildCall();
  await expect(switchVoice({ ...source, user_id: "2" }, meeting)).rejects.toThrow();
  await expect(switchVoice({ ...source, session_id: "old" }, meeting)).rejects.toThrow();
  await expect(switchVoice(source, dm())).rejects.toThrow();
  await expect(switchVoice(source, { ...meeting, guild_id: "999" })).rejects.toThrow();
  const elsewhere = { ...source, session_id: "elsewhere" };
  emit("VOICE_STATE_UPDATE", elsewhere);
  await expect(switchVoice(elsewhere, meeting)).rejects.toThrow();
  await expect(switchVoice(source, meeting)).rejects.toThrow();
  expect(leave).not.toHaveBeenCalled();
  expect(active()?.channelId).toBe(lounge.id);
});

test.each(["disconnect", "replacement", "account", "gateway", "full", "access", "Stage", "release failure", "timeout"])(
  "a pending move cannot restart after %s, even when both exit signals eventually arrive",
  async (reason) => {
    const source = await guildCall();
    if (reason === "release failure") leave.mockRejectedValueOnce(new Error("private"));
    const moving = reason === "Stage" ? switchVoice(source, liveStage, { stageId: stage.id }) : switchVoice(source, meeting);
    const rejected = expect(moving).rejects.toThrow();
    switch (reason) {
      case "disconnect": leaveVoice(); break;
      case "replacement": emit("VOICE_STATE_UPDATE", { ...source, session_id: "other" }); break;
      case "account": emit("READY", { user: { id: "2" }, session_id: "new", guilds: [] }); break;
      case "gateway": emit("CONNECTION_CLOSED", null); break;
      case "full": emit("VOICE_STATE_UPDATE", { ...source, user_id: "2", channel_id: meeting.id }); break;
      case "access": emit("CHANNEL_UPDATE", { id: meeting.id, nsfw: true }); break;
      case "Stage": emit("STAGE_INSTANCE_CREATE", { ...stage, id: "301" }); break;
      case "timeout": await vi.advanceTimersByTimeAsync(10_000); break;
    }
    emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
    await rejected;
    await vi.advanceTimersByTimeAsync(0);
    expect(join).toHaveBeenCalledOnce();
    expect(leave).toHaveBeenCalledOnce();
    expect(active()).toBeNull();
    expect(getPath()).toBe("/channels/@me");
  },
);

test("a new local call takes precedence over a move still waiting for native release", async () => {
  const source = await guildCall();
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  startVoice(dm(), "start");
  await expect(moving).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls.map((args) => args[1])).toEqual([lounge.id, "10"]);
  expect(active()).toMatchObject({ channelId: "10", phase: "connected" });
});

test("losing connect during new device setup cancels the move even if access returns", async () => {
  const source = await guildCall();
  vi.mocked(openVoiceAudio).mockImplementationOnce(async () => {
    emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [{ id: "100", deny: String(Permissions.CONNECT), allow: "0" }] });
    emit("CHANNEL_UPDATE", { id: meeting.id, permission_overwrites: [] });
    return io;
  });
  const moving = switchVoice(source, meeting);
  emit("VOICE_STATE_UPDATE", { ...source, channel_id: null });
  await expect(moving).rejects.toThrow();
  expect(vi.mocked(openVoiceAudio).mock.calls[1][0].aborted).toBe(true);
  expect(join).toHaveBeenCalledOnce();
  expect(active()).toBeNull();
});

test("a delayed join after logout releases its own connection without starting the mic", async () => {
  join.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve("stale"), 10)));
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(0);
  emit("LOGOUT", null);
  await vi.advanceTimersByTimeAsync(10);
  expect(leave.mock.calls).toEqual([["stale"]]);
  expect(active()).toBeNull();
  expect(io.setEnabled).not.toHaveBeenCalled();
});

test("a late media batch after disconnect cannot enable audio on the next call", async () => {
  exchange.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(connected), 260)));
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(250);
  expect(exchange).toHaveBeenCalledOnce();
  emit("CONNECTION_CLOSED", null);
  exchange.mockResolvedValue({ ...connected, phase: "securing" });
  startVoice(dm(), "start");
  await vi.advanceTimersByTimeAsync(10);
  expect(active()?.phase).toBe("securing");
  expect(io.setEnabled.mock.calls).toEqual([[false, false]]);
  expect(io.play).not.toHaveBeenCalled();
});

test("a failed answer restores only the matching ring and never exposes the transport error", async () => {
  emit("CALL_CREATE", ring);
  const original = useVoiceStateStore.getState().rings[0];
  startVoice(dm(), "join");
  expect(active()).toBeNull();
  join.mockRejectedValueOnce(new Error("private"));
  startVoice(dm(), "accept");
  expect(useVoiceStateStore.getState().rings[0].handled).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(join.mock.calls).toEqual([["1", "10", "accept", "20", false, false]]);
  expect(active()).toBeNull();
  expect(useVoiceStateStore.getState().rings[0]).toBe(original);
  expect(showToast).toHaveBeenCalledWith("RTC Disconnected", { kind: "error" });
  startVoice(dm(), "accept");
  emit("CALL_CREATE", { ...ring, message_id: "21" });
  await vi.advanceTimersByTimeAsync(0);
  expect(join).toHaveBeenCalledOnce();
  expect(useVoiceStateStore.getState().rings).toMatchObject([{ messageId: "21" }]);
});

test("three minutes alone in a DM call end it, but a peer stops the clock", async () => {
  const { stop } = trackSounds();
  try {
    startVoice(dm(), "start");
    await vi.advanceTimersByTimeAsync(0);
    const self = { channel_id: "10", user_id: "1", session_id: "here" };
    emit("CALL_CREATE", { channel_id: "10", message_id: "22", voice_states: [self] });
    await vi.advanceTimersByTimeAsync(170_000);
    const peer = { channel_id: "10", user_id: "2", session_id: "peer" };
    emit("VOICE_STATE_UPDATE", peer);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(active()?.channelId).toBe("10");
    emit("VOICE_STATE_UPDATE", { ...peer, channel_id: null });
    await vi.advanceTimersByTimeAsync(179_000);
    expect(active()?.channelId).toBe("10");
    await vi.advanceTimersByTimeAsync(2000);
    expect(active()).toBeNull();
  } finally { stop(); }
});
