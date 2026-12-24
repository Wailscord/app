import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { readSaved, setting } from "../userSettings";
import { updateUserSettings } from "./misc";
import { editUserSettings, hasSettingsDraft, onSettingsReset, resetSettingsDraft, saveSettingsDraft, startSettingsDraft } from "./settingsDraft";
import { acceptSettingsPatch } from "./settingsTestServer";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { updateUserSettings: save }, proxied: (url: string) => url }));

let stop: () => void;
const failed = vi.fn();

beforeEach(() => {
  save.mockImplementation(acceptSettingsPatch);
  emit("READY", { user: { id: "me", username: "me" }, guilds: [], user_settings: {
    appearance: { theme: "DARK", developerMode: true }, privacy: { restrictedGuildIds: ["1", "2"] },
  } });
  stop = startSettingsDraft(failed);
});

afterEach(() => {
  emit("LOGOUT", null);
  stop();
  save.mockReset();
  failed.mockReset();
});

test("several changes show at once and are saved in one request", async () => {
  await editUserSettings({ appearance: { theme: "LIGHT" } });
  await editUserSettings({ textAndImages: { messageDisplayCompact: true } });
  await editUserSettings({ appearance: { developerMode: false } });
  expect(setting("appearance", "theme")).toBe("LIGHT");
  expect(readSaved(() => setting("appearance", "theme"))).toBe("DARK");
  expect(save).not.toHaveBeenCalled();
  await saveSettingsDraft();
  expect(save).toHaveBeenCalledExactlyOnceWith("me", { appearance: { theme: "LIGHT", developerMode: false }, textAndImages: { messageDisplayCompact: true } });
  expect(hasSettingsDraft()).toBe(false);
  expect(setting("appearance", "theme")).toBe("LIGHT");
});

test("changing a setting back leaves nothing to save", async () => {
  await editUserSettings({ appearance: { theme: "LIGHT" }, privacy: { restrictedGuildIds: ["2"] } });
  await editUserSettings({ appearance: { theme: "DARK" }, privacy: { restrictedGuildIds: ["2", "1"] } });
  expect(hasSettingsDraft()).toBe(false);
});

test("reset restores the saved settings and what changed with them", async () => {
  const restore = vi.fn();
  onSettingsReset(restore);
  await editUserSettings({ appearance: { theme: "LIGHT" } });
  resetSettingsDraft();
  expect(setting("appearance", "theme")).toBe("DARK");
  expect(restore).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});

test("a failed save keeps the changes", async () => {
  save.mockRejectedValueOnce(new Error("rate limited"));
  await editUserSettings({ appearance: { theme: "LIGHT" } });
  await expect(saveSettingsDraft()).rejects.toThrow("rate limited");
  expect(setting("appearance", "theme")).toBe("LIGHT");
  expect(hasSettingsDraft()).toBe(true);
});

test("a change made while saving stays unsaved", async () => {
  await editUserSettings({ appearance: { theme: "LIGHT" } });
  const saving = saveSettingsDraft();
  await editUserSettings({ appearance: { developerMode: false } });
  await saving;
  expect(readSaved(() => setting("appearance", "theme"))).toBe("LIGHT");
  expect(setting("appearance", "developerMode")).toBe(false);
  await saveSettingsDraft();
  expect(save).toHaveBeenLastCalledWith("me", { appearance: { developerMode: false } });
});

test("other writes don't send the draft, and closing the window saves it", async () => {
  await editUserSettings({ appearance: { theme: "LIGHT" } });
  await updateUserSettings(() => ({ status: { status: setting("appearance", "theme") === "DARK" ? "idle" : "dnd" } }));
  expect(save).toHaveBeenLastCalledWith("me", { status: { status: "idle" } });
  stop();
  await vi.waitFor(() => expect(hasSettingsDraft()).toBe(false));
  expect(save).toHaveBeenLastCalledWith("me", { appearance: { theme: "LIGHT" } });
  await editUserSettings({ appearance: { theme: "DARK" } });
  expect(save).toHaveBeenLastCalledWith("me", { appearance: { theme: "DARK" } });
  expect(failed).not.toHaveBeenCalled();
});
