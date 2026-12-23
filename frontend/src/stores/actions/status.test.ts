import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { getActivities, getPresence, getStatus } from "../presence";
import { getCustomStatus, getHourCycle, getLocaleSetting, getStatusSetting, getTheme, setting, useUserSettingsStore } from "../userSettings";
import { initialClearAfter } from "../customStatus";
import { updateUserSettings } from "./misc";
import { acceptSettingsPatch } from "./settingsTestServer";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { updateUserSettings: save }, proxied: (url: string) => url }));

const game = { type: 0, name: "Game" };
const sessions = [
  { status: "idle", activities: [] },
  { active: true, status: "online", activities: [{ type: 4, name: "Custom Status", state: "old" }, game] },
];

function ready(id: string, status: Record<string, unknown>) {
  emit("READY", { user: { id, username: id }, sessions, guilds: [], user_settings: { status } });
}

beforeEach(() => {
  vi.useFakeTimers();
  save.mockImplementation(acceptSettingsPatch);
  ready("me", { status: "dnd", showCurrentGame: true, customStatus: { text: "busy" } });
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  save.mockReset();
});

test("the clear-after choice matches how long the current status still has", () => {
  const now = new Date(2026, 11, 30, 10).getTime(), hour = 3_600_000;
  const left = (ms: number) => initialClearAfter(String(now + ms), now);
  expect(initialClearAfter(undefined, now)).toBe(24 * hour);
  expect(initialClearAfter("0", now)).toBe(0);
  expect([left(hour / 4), left(hour * 0.75), left(2 * hour), left(6 * hour), left(20 * hour)]).toEqual([hour / 2, hour, 4 * hour, 24 * hour, 24 * hour]);
});

test("a failed edit cannot overwrite the previous status or leak into a queued visibility change", async () => {
  save.mockRejectedValueOnce(new Error("offline"));
  const edit = updateUserSettings({ status: { customStatus: null } });
  const visibility = updateUserSettings({ status: { status: "idle" } });
  await expect(edit).rejects.toThrow("offline");
  await visibility;
  expect(getCustomStatus()?.text).toBe("busy");
  expect(getPresence("me")).toMatchObject({ status: "idle", activities: [{ type: 4, state: "busy" }, game] });
  expect(setting("status", "showCurrentGame")).toBe(true);
});

test("rapid clock and language changes keep the last accepted appearance and time zone", async () => {
  const localization = { locale: "en-US", timezoneName: "Europe/Amsterdam" };
  const appearance = { theme: "MIDNIGHT", developerMode: true };
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { appearance, localization } });
  save.mockImplementationOnce(async () => {
    await Promise.resolve();
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {
      appearance: { ...appearance, timestampHourCycle: "H23" }, localization,
    } });
    return { settings: useUserSettingsStore.getState().settings };
  });
  const clock = updateUserSettings({ appearance: { timestampHourCycle: "H23" } });
  const language = updateUserSettings({ localization: { locale: "de" } });
  expect(save).toHaveBeenCalledTimes(1);
  await Promise.all([clock, language]);
  expect(getHourCycle()).toBe("H23");
  expect(getTheme()).toBe("midnight");
  expect(setting("appearance", "developerMode")).toBe(true);
  expect(getLocaleSetting()).toBe("de");
  expect(setting("localization", "timezoneName")).toBe("Europe/Amsterdam");
});

test("reconnecting discards queued language saves without holding up the next login", async () => {
  const first = updateUserSettings({ localization: { locale: "de" } });
  const second = updateUserSettings({ localization: { locale: "fr" } });
  ready("other", { status: "idle" });
  const current = updateUserSettings({ localization: { locale: "ja" } });
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  await expect(second).rejects.toMatchObject({ name: "AbortError" });
  await current;
  expect(save).toHaveBeenCalledTimes(2);
  expect(getLocaleSetting()).toBe("ja");
});

test("a server response wins over the submitted status, including a rejected stale write", async () => {
  save.mockImplementationOnce(async () => {
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { status: { status: "invisible" } } });
    throw new Error("out of date");
  });
  await expect(updateUserSettings({ status: { status: "online" } })).rejects.toThrow("out of date");
  expect(getStatus("me")).toBe("invisible");
  expect(getActivities("me")).toEqual([game]);
});

test("a successful native call does not overwrite the canonical settings it dispatched", async () => {
  save.mockImplementationOnce(async () => {
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { status: { status: "idle", customStatus: { text: "accepted" } } } });
    return { settings: useUserSettingsStore.getState().settings };
  });
  await updateUserSettings({ status: { customStatus: { text: "submitted" } } });
  expect(getStatus("me")).toBe("idle");
  expect(getActivities("me")).toMatchObject([{ state: "accepted" }, game]);
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {} });
  expect(getPresence("me")).toMatchObject({ status: "online", activities: [game] });
});

test("queued edits see the canonical native response even before its dispatch arrives", async () => {
  save.mockImplementationOnce(async () => ({ settings: {
    status: { status: "idle", customStatus: { text: "accepted" } },
    versions: { dataVersion: 8 },
  } }));
  const first = updateUserSettings({ status: { customStatus: { text: "submitted" } } });
  const queued = updateUserSettings(() => ({ status: { customStatus: { text: `${getCustomStatus()?.text} again` } } }));
  await Promise.all([first, queued]);
  expect(getCustomStatus()?.text).toBe("accepted again");
  expect(getStatus("me")).toBe("idle");
});

test("an invalid-settings readback is visible to the next queued edit before rethrowing", async () => {
  save.mockImplementationOnce(async () => ({
    settings: { status: { status: "idle", customStatus: { text: "canonical reload" } }, versions: { dataVersion: 11 } },
    error: { status: 400, message: "Invalid settings", body: { code: 50105, message: "Invalid settings" } },
  }));
  const rejected = updateUserSettings({ status: { customStatus: { text: "rejected" } } });
  const queued = updateUserSettings(() => ({ status: { customStatus: { text: `${getCustomStatus()?.text} again` } } }));
  await expect(rejected).rejects.toMatchObject({ status: 400, code: 50105 });
  await queued;
  expect(getCustomStatus()?.text).toBe("canonical reload again");
  expect(getStatus("me")).toBe("idle");
});

test("a stale same-account rejection cannot apply its readback to a replacement login", async () => {
  let finish!: (value: { settings: Record<string, unknown>; error: { status: number; message: string; body: { code: number } } }) => void;
  save.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const rejected = updateUserSettings({ status: { customStatus: { text: "rejected" } } });
  emit("LOGOUT", null);
  ready("me", { status: "online", customStatus: { text: "replacement session" } });
  finish({ settings: { status: { customStatus: { text: "old session readback" } } }, error: { status: 400, message: "Invalid settings", body: { code: 50105 } } });
  await expect(rejected).rejects.toMatchObject({ name: "AbortError" });
  expect(getCustomStatus()?.text).toBe("replacement session");
});

test.each([
  [8, 9, "newer gateway"],
  [10, 9, "native response"],
] as const)("native version %s and gateway version %s retain the newest canonical snapshot", async (nativeVersion, gatewayVersion, expected) => {
  save.mockImplementationOnce(async () => {
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: {
      status: { customStatus: { text: "newer gateway" } }, versions: { dataVersion: gatewayVersion },
    } });
    return { settings: { status: { customStatus: { text: "native response" } }, versions: { dataVersion: nativeVersion } } };
  });
  await updateUserSettings({ status: { customStatus: { text: "submitted" } } });
  expect(getCustomStatus()?.text).toBe(expected);
});

test("a delayed older full settings event cannot undo the native readback and READY starts a new version history", async () => {
  save.mockResolvedValueOnce({ settings: { status: { customStatus: { text: "canonical native" } }, versions: { dataVersion: 12 } } });
  await updateUserSettings({ status: { customStatus: { text: "submitted" } } });
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, partial: false, decoded: {
    status: { customStatus: { text: "late event" } }, versions: { dataVersion: 11 },
  } });
  expect(getCustomStatus()?.text).toBe("canonical native");
  emit("READY", { user: { id: "me", username: "me" }, guilds: [], user_settings: {
    status: { customStatus: { text: "new login" } }, versions: { dataVersion: 1 },
  } });
  expect(getCustomStatus()?.text).toBe("new login");
});

test("custom and visibility deadlines refresh subscribers independently and stale sessions cannot revive them", async () => {
  const now = Date.now();
  await updateUserSettings({ status: {
    statusExpiresAtMs: String(now + 5000), customStatus: { emojiId: "123", emojiName: "tools", expiresAtMs: String(now + 1000) },
  } });
  expect(getActivities("me")).toMatchObject([{ type: 4, emoji: { id: "123", name: "tools" }, timestamps: { end: now + 1000 } }, game]);
  const before = useUserSettingsStore.getState().v;
  vi.advanceTimersByTime(1000);
  expect(useUserSettingsStore.getState().v).not.toBe(before);
  expect(getCustomStatus()).toBeNull();
  expect(getActivities("me")).toEqual([game]);
  expect(getStatus("me")).toBe("dnd");
  vi.advanceTimersByTime(4000);
  emit("SESSIONS_REPLACE", sessions);
  expect(getStatusSetting()).toBe("online");
  expect(getPresence("me")).toMatchObject({ status: "online", activities: [game] });
});

test("a newer idle event overrides an older snapshot without changing the saved status", () => {
  emit("DESKTOP_IDLE", { idle: true, revision: 3 });
  emit("READY", {
    user: { id: "me", username: "me" }, guilds: [], sessions, desktop_idle: { idle: false, revision: 2 },
    user_settings: { status: { status: "online", customStatus: { text: "working" } } },
  });
  emit("SESSIONS_REPLACE", sessions);
  expect(getPresence("me")).toMatchObject({ status: "idle", activities: [{ state: "working" }, game] });
  expect(getStatusSetting()).toBe("online");
  emit("DESKTOP_IDLE", { idle: false, revision: 4 });
  emit("DESKTOP_IDLE", { idle: true, revision: 3 });
  expect(getStatus("me")).toBe("online");
  expect(save).not.toHaveBeenCalled();
});

test("returning does not override manual idle, and visibility expires to the current desktop state", async () => {
  emit("DESKTOP_IDLE", { idle: true, revision: 1 });
  expect(getStatus("me")).toBe("dnd");
  await updateUserSettings({ status: { status: "invisible", statusExpiresAtMs: String(Date.now() + 1000) } });
  expect(getStatus("me")).toBe("invisible");
  vi.advanceTimersByTime(1000);
  expect(getStatus("me")).toBe("idle");
  await updateUserSettings({ status: { status: "idle" } });
  emit("DESKTOP_IDLE", { idle: false, revision: 2 });
  expect(getStatus("me")).toBe("idle");
  emit("LOGOUT", null);
  emit("READY", {
    user: { id: "other", username: "other" }, guilds: [], desktop_idle: { idle: false, revision: 5 },
    sessions: [{ active: true, status: "idle" }],
  });
  emit("DESKTOP_IDLE", { idle: true, revision: 3 });
  expect(getStatus("other")).toBe("online");
});

test("replacing or clearing a custom status cancels the previous expiry", async () => {
  await updateUserSettings({ status: { customStatus: { text: "brief", expiresAtMs: String(Date.now() + 500) } } });
  await updateUserSettings({ status: { customStatus: { text: "permanent" } } });
  vi.advanceTimersByTime(501);
  expect(getActivities("me")).toMatchObject([{ state: "permanent" }, game]);
  await updateUserSettings({ status: { customStatus: null } });
  expect(getActivities("me")).toEqual([game]);
  expect(getStatus("me")).toBe("dnd");
});

test("late and queued saves cannot alter a new login, even for the same account", async () => {
  const edit = updateUserSettings({ status: { status: "idle" } });
  const queued = updateUserSettings({ status: { customStatus: null } });
  emit("LOGOUT", null);
  ready("me", { status: "online", customStatus: { text: "new login" } });
  await expect(edit).rejects.toMatchObject({ name: "AbortError" });
  await expect(queued).rejects.toMatchObject({ name: "AbortError" });
  expect(save).toHaveBeenCalledTimes(1);
  expect(setting("status", "customStatus", "text")).toBe("new login");
  expect(getStatus("me")).toBe("online");
});

test("logout cancels expiry and a READY without settings drops the old account's status", () => {
  ready("me", { customStatus: { text: "brief", expiresAtMs: String(Date.now() + 1000) } });
  emit("LOGOUT", null);
  expect(vi.getTimerCount()).toBe(0);
  ready("other", { status: "invisible", customStatus: { text: "another" } });
  vi.advanceTimersByTime(1000);
  expect(getStatus("other")).toBe("invisible");
  expect(getCustomStatus()?.text).toBe("another");
  emit("READY", { user: { id: "third", username: "third" }, guilds: [] });
  expect(getCustomStatus()).toBeNull();
  expect(getActivities("third")).toEqual([]);
});
