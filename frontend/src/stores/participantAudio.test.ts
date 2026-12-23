import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { showToast } from "@/extensions/registry";
import { volumePercent } from "@/utils/volume";
import { emit } from "./dispatcher";
import { setParticipantVolume, toggleParticipantMute, toggleSoundboardMute, useParticipantAudio } from "./participantAudio";
import { setting, useUserSettingsStore } from "./userSettings";
import { acceptSettingsPatch } from "./actions/settingsTestServer";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { updateUserSettings: save }, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));

const audio = (id: string) => useParticipantAudio.getState().users.get(id);
const saved = (id: string) => setting("audioContextSettings", "user", id);

function login(id = "1", user: Record<string, unknown> = {}) {
  emit("READY", { user: { id }, guilds: [], user_settings: {
    audioContextSettings: { user, stream: { "2": { muted: true, volume: 18 } } },
  } });
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1750000000000 });
  save.mockImplementation(acceptSettingsPatch);
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  save.mockReset();
});

test("the slider changes playback immediately and writes only the final levels after two idle seconds", async () => {
  login("1", { "2": {}, "3": { volume: 14.35873, soundboardMuted: true } });
  expect(audio("2")?.volume).toBe(0);
  expect(audio("3")?.volume).toBeCloseTo(14.35873);
  expect(volumePercent(14.35873)).toBeCloseTo(50);
  setParticipantVolume("1", "2", 50);
  expect(audio("2")?.volume).toBeCloseTo(14.35873);
  vi.advanceTimersByTime(1800);
  setParticipantVolume("1", "2", 200);
  setParticipantVolume("1", "3", 100);
  expect(audio("2")?.volume).toBeCloseTo(199.52623);
  expect(volumePercent(199.52623)).toBeCloseTo(200);
  await vi.advanceTimersByTimeAsync(1999);
  expect(save).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(save).toHaveBeenCalledOnce();
  expect(saved("2")).toMatchObject({ modifiedAt: "1750000003800", volume: expect.closeTo(199.52623) });
  expect(saved("3")).toMatchObject({ volume: 100, soundboardMuted: true });
  expect(setting("audioContextSettings", "stream", "2")).toEqual({ muted: true, volume: 18 });
});

test("stream mute flushes both gains and resetting it preserves the same owner's voice settings", async () => {
  login();
  const stream = () => useParticipantAudio.getState().streams.get("2");
  expect(stream()).toMatchObject({ muted: true, volume: 18 });
  setParticipantVolume("1", "2", 150);
  toggleParticipantMute("1", "2", "stream");
  await vi.advanceTimersByTimeAsync(0);
  expect(save).toHaveBeenCalledOnce();
  expect(stream()).toBeUndefined();
  expect(setting("audioContextSettings", "stream", "2")).toBeUndefined();
  expect(saved("2")).toMatchObject({ volume: expect.closeTo(141.25375), muted: false });
  setParticipantVolume("1", "2", 0, "stream");
  toggleSoundboardMute("1", "2");
  await vi.advanceTimersByTimeAsync(0);
  expect(setting("audioContextSettings", "stream", "2")).toMatchObject({ volume: 0, muted: false });
  expect(audio("2")).toMatchObject({ volume: expect.closeTo(141.25375), soundboardMuted: true });
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { audioContextSettings: { stream: { "2": {} } } } });
  expect(stream()?.volume).toBe(0);
  login("3");
  expect(stream()).toMatchObject({ muted: true, volume: 18 });
});

test("mute flushes all volumes and a later reset deletes only default entries", async () => {
  login();
  setParticipantVolume("1", "2", 0);
  toggleParticipantMute("1", "3");
  expect(audio("3")).toEqual({ muted: true, soundboardMuted: false, volume: 100 });
  expect(save).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("2")).toMatchObject({ volume: 0 });
  expect(saved("3")).toMatchObject({ muted: true, volume: 100 });
  toggleParticipantMute("1", "3");
  await vi.advanceTimersByTimeAsync(3000);
  expect(save).toHaveBeenCalledTimes(2);
  expect(saved("3")).toBeUndefined();
  expect(saved("2")).toMatchObject({ volume: 0 });
});

test("resetting gain and mute flags preserves a saved soundboard timestamp but not the zero default", async () => {
  const soundboardMutedUntilMs = "1750000600000";
  login("1", {
    "2": { volume: 25, soundboardMutedUntilMs },
    "3": { volume: 100, muted: true, soundboardMutedUntilMs: "0" },
    "4": { volume: 100, soundboardMuted: true, soundboardMutedUntilMs },
  });
  setParticipantVolume("1", "2", 100);
  toggleParticipantMute("1", "3");
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("2")).toMatchObject({ volume: 100, soundboardMuted: false, soundboardMutedUntilMs });
  expect(saved("3")).toBeUndefined();
  toggleSoundboardMute("1", "4");
  toggleParticipantMute("1", "2");
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("4")).toMatchObject({ soundboardMuted: false, soundboardMutedUntilMs });
  expect(saved("2")).toMatchObject({ muted: true, soundboardMutedUntilMs });
});

test("new levels survive an earlier reply and rebase on newly received mute and soundboard settings", async () => {
  login("1", { "2": { volume: 100, soundboardMutedUntilMs: "1750000600000" } });
  save.mockImplementationOnce((_account: string, patch: Record<string, unknown>) => {
    const accepted = { ...useUserSettingsStore.getState().settings, audioContextSettings: patch.audioContextSettings };
    return new Promise<{ settings: Record<string, unknown> }>((resolve) => setTimeout(() => resolve({ settings: accepted }), 100));
  });
  toggleParticipantMute("1", "2");
  setParticipantVolume("1", "2", 150);
  toggleParticipantMute("1", "3");
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { audioContextSettings: { user: {
    "2": { volume: 100, muted: true, soundboardMuted: true, soundboardMutedUntilMs: "1750001200000" }, "4": { volume: 75 },
  } } } });
  expect(audio("2")).toEqual({ muted: true, soundboardMuted: true, volume: expect.closeTo(141.25375) });
  expect(audio("3")?.muted).toBe(true);
  expect(audio("4")?.volume).toBe(75);
  await vi.advanceTimersByTimeAsync(2500);
  expect(save).toHaveBeenCalledTimes(2);
  expect(saved("2")).toMatchObject({ muted: true, volume: expect.closeTo(141.25375), soundboardMuted: true, soundboardMutedUntilMs: "1750001200000" });
  expect(saved("3")).toMatchObject({ muted: true });
  expect(saved("4")).toEqual({ volume: 75 });
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {} });
  expect(audio("2")).toBeUndefined();
  expect(audio("3")).toBeUndefined();
});

test("soundboard mute is independent of speech and survives a volume reset", async () => {
  login("1", { "2": { volume: 100, soundboardMuted: true } });
  expect(audio("2")).toEqual({ muted: false, soundboardMuted: true, volume: 100 });
  toggleSoundboardMute("1", "2");
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("2")).toBeUndefined();
  setParticipantVolume("1", "2", 0);
  toggleSoundboardMute("1", "2");
  expect(audio("2")).toEqual({ muted: false, soundboardMuted: true, volume: 0 });
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("2")).toMatchObject({ muted: false, soundboardMuted: true, volume: 0 });
  setParticipantVolume("1", "2", 100);
  await vi.advanceTimersByTimeAsync(2000);
  expect(saved("2")).toMatchObject({ volume: 100, soundboardMuted: true });
  toggleParticipantMute("1", "2");
  toggleSoundboardMute("1", "2");
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("2")).toMatchObject({ muted: true, soundboardMuted: false });
});

test("a failed sync doesn't undo a mute or retry until another edit", async () => {
  login();
  vi.spyOn(console, "error").mockImplementation(() => {});
  save.mockRejectedValueOnce(new Error("offline"));
  toggleParticipantMute("1", "2");
  await vi.advanceTimersByTimeAsync(5000);
  expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/failed/i), { kind: "error" });
  expect(save).toHaveBeenCalledOnce();
  expect(audio("2")?.muted).toBe(true);
  setParticipantVolume("1", "2", 50);
  await vi.advanceTimersByTimeAsync(2000);
  expect(saved("2")).toMatchObject({ muted: true, volume: expect.closeTo(14.35873) });
});

test("logout cancels delayed edits and clears failed or in-flight changes even on re-login", async () => {
  login();
  toggleParticipantMute("1", "1");
  setParticipantVolume("1", "1", 0);
  setParticipantVolume("1", "2", 10);
  login("3", { "2": { volume: 80 } });
  toggleParticipantMute("1", "2");
  await vi.advanceTimersByTimeAsync(2000);
  expect(save).not.toHaveBeenCalled();
  expect(audio("2")).toEqual({ volume: 80, muted: false, soundboardMuted: false });
  toggleParticipantMute("3", "2");
  toggleParticipantMute("3", "4");
  emit("LOGOUT", null);
  login("3");
  await vi.advanceTimersByTimeAsync(2000);
  expect(audio("2")).toBeUndefined();
  expect(audio("4")).toBeUndefined();
  expect(showToast).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledExactlyOnceWith("3", expect.anything());
});

test("the 301st preference evicts the least recently edited participant", async () => {
  const users = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [String(i + 2), { muted: true, volume: 100, modifiedAt: String(i + 10) }]));
  users["99"].modifiedAt = "2";
  login("1", users);
  toggleParticipantMute("1", "302");
  await vi.advanceTimersByTimeAsync(0);
  expect(saved("99")).toBeUndefined();
  expect(audio("99")).toBeUndefined();
  expect(saved("2")).toEqual(users["2"]);
  expect(saved("302")).toMatchObject({ muted: true, volume: 100 });
});
