import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { isFolderExpanded, toggleFolder } from "../local";
import { getGuildFolders, getGuildPositions, mergeSettingsLocal, setting } from "../userSettings";
import { updateGuildFolders } from "./guildFolders";
import { acceptSettingsPatch } from "./settingsTestServer";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { updateUserSettings: save }, proxied: (url: string) => url }));

function ready() {
  emit("READY", {
    user: { id: "1", username: "local" },
    guilds: [{ id: "12" }, { id: "13" }, { id: "14", unavailable: true }, { id: "15", unavailable: true }],
    user_settings: {
      guildFolders: {
        folders: [{ id: { value: "42" }, guildIds: ["12", "14"], color: "123", name: "Music" }, { guildIds: ["13"] }],
        guildPositions: ["12", "14", "13", "16"],
      },
    },
  });
}

beforeEach(() => {
  save.mockImplementation(acceptSettingsPatch);
  ready();
});

afterEach(() => {
  emit("LOGOUT", null);
  save.mockReset();
});

test("saving includes the whole folder section with 64-bit wrappers as strings, including black", async () => {
  await updateGuildFolders({ type: "edit", id: "42", name: "  Study  ", color: 0 });
  expect(save).toHaveBeenCalledWith("1", { guildFolders: {
    folders: [
      { id: "42", guildIds: ["12", "14"], name: "Study", color: "0" },
      { guildIds: ["13"] }, { guildIds: ["16"] }, { guildIds: ["15"] },
    ],
    guildPositions: ["12", "14", "13", "16", "15"],
  } });
  expect(getGuildFolders()[0]).toMatchObject({ name: "Study", color: 0 });
  await updateGuildFolders({ type: "edit", id: "42", name: "   ", color: null });
  expect(setting("guildFolders", "folders")).toContainEqual({ id: "42", guildIds: ["12", "14"] });
});

test("queued reorders preserve a preceding rename and unrelated local preferences", async () => {
  const rename = updateGuildFolders({ type: "edit", id: "42", name: "Games", color: 1 });
  const move = updateGuildFolders({ type: "move", source: "13", target: "12", placement: "before" });
  mergeSettingsLocal({ appearance: { developerMode: true } });
  await Promise.all([rename, move]);
  expect(getGuildPositions()).toEqual(["13", "12", "14", "16", "15"]);
  expect(getGuildFolders()[0]).toEqual({ id: "42", guildIds: ["13", "12", "14"], name: "Games", color: 1 });
  expect(setting("appearance", "developerMode")).toBe(true);
});

test("failed ungroup leaves the order and expansion intact, successful retry clears only the removed folder", async () => {
  toggleFolder("42");
  save.mockRejectedValueOnce(new Error("offline"));
  await expect(updateGuildFolders({ type: "ungroup", id: "42" })).rejects.toThrow("offline");
  expect(isFolderExpanded("42")).toBe(true);
  expect(getGuildFolders()[0].id).toBe("42");
  await updateGuildFolders({ type: "ungroup", id: "42" });
  expect(isFolderExpanded("42")).toBe(false);
  expect(getGuildFolders().map((f) => f.guildIds)).toEqual([["12"], ["14"], ["13"], ["16"], ["15"]]);
});

test("unchanged moves never patch or normalize settings", async () => {
  await updateGuildFolders({ type: "move", source: "13", target: "folder:42", placement: "after" });
  expect(save).not.toHaveBeenCalled();
  expect(getGuildPositions()).toEqual(["12", "14", "13", "16"]);
});

test("queued edits do not cross a new session", async () => {
  const rename = updateGuildFolders({ type: "edit", id: "42", name: "Games", color: null });
  const ungroup = updateGuildFolders({ type: "ungroup", id: "42" });
  emit("LOGOUT", null);
  ready();
  await expect(rename).rejects.toMatchObject({ name: "AbortError" });
  await expect(ungroup).rejects.toMatchObject({ name: "AbortError" });
  expect(save).toHaveBeenCalledTimes(1);
  expect(getGuildFolders()[0].name).toBe("Music");
});
