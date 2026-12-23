import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { closeSettings, openSettings, useSettingsModal } from "@/views/settings/store";
import { saveProfile } from "./actions/account";
import { emit } from "./dispatcher";
import { getGuilds } from "./guild";
import { selectableTags, visibleServerTag } from "./primaryGuild";
import { getCurrentUser } from "./user";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const identity = { identity_guild_id: "50", identity_enabled: true, badge: "leaf", tag: "TREE" };
const joined = "2026-01-01T04:30:00Z";
const self = { user_id: ME.id, roles: [], joined_at: joined, pending: false };
const guild = { id: "50", name: "Forest", joined_at: joined, members: [self], features: ["GUILD_TAGS"], profile: { badge: "leaf", tag: "TREE" } };
function login() {
  emit("READY", { user: { ...ME, primary_guild: null }, session_id: "gateway", auth_session_id_hash: "account",
    guilds: [guild, { ...guild, id: "51", profile: null },
    { ...guild, id: "52", members: [{ ...self, pending: true }] }, { ...guild, id: "53", features: [] },
    { ...guild, id: "54", joined_at: null }, { ...guild, id: "55", members: [] }] });
}

beforeEach(() => {
  service.request.mockReset();
  login();
});
afterEach(() => {
  closeSettings();
  emit("LOGOUT", null);
});

test("Adopt Tag stages the main editor without changing identity until Save", async () => {
  openSettings("profiles", { adoptTag: "50" });
  expect(useSettingsModal.getState()).toMatchObject({ open: true, requested: "profiles", guildId: null, adoptTag: "50" });
  expect(getCurrentUser()?.primary_guild).toBeNull();
  closeSettings();
  expect(useSettingsModal.getState().adoptTag).toBeUndefined();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 200, body: { primary_guild: identity } });
  await saveProfile(ME.id, undefined, { primaryGuildId: "50" });
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PUT", "/users/@me/clan", null, { identity_guild_id: "50", identity_enabled: true });
  expect(getCurrentUser()).toMatchObject({ username: ME.username, primary_guild: identity });
  service.request.mockResolvedValueOnce({ status: 200, body: { clan: null } });
  await saveProfile(ME.id, undefined, { primaryGuildId: null });
  expect(service.request).toHaveBeenLastCalledWith("PUT", "/users/@me/clan", null, { identity_guild_id: null, identity_enabled: false });
  expect(getCurrentUser()?.primary_guild).toBeNull();
});

test("only joined, nonpending members can adopt a configured and enabled tag", async () => {
  expect(Array.from(selectableTags(getGuilds(), ME, null).keys())).toEqual(["50"]);
  for (const id of ["51", "52", "53", "54", "55", "56"]) {
    await expect(saveProfile(ME.id, undefined, { primaryGuildId: id, bio: "also unsent" })).rejects.toThrow();
  }
  await expect(saveProfile(ME.id, "50", { primaryGuildId: "50" })).rejects.toThrow();
  emit("GUILD_MEMBER_REMOVE", { guild_id: "50", user: ME });
  await expect(saveProfile(ME.id, undefined, { primaryGuildId: "50" })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("pending adoption is revalidated after other profile changes finish", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { bio: "new" } });
  const saving = saveProfile(ME.id, undefined, { bio: "new", primaryGuildId: "50" });
  emit("GUILD_UPDATE", { id: "50", features: [] });
  await expect(saving).rejects.toThrow();
  expect(getCurrentUser()).toMatchObject({ bio: "new", primary_guild: null });
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("an active tag remains clearable when its server is unavailable but never becomes an adoption candidate", () => {
  const user = { ...ME, primary_guild: identity };
  expect(selectableTags([], user, "50").get("50")).toMatchObject({ id: "50", tag: "TREE" });
  expect(selectableTags([], user, null).size).toBe(0);
  expect(visibleServerTag({ ...user, primary_guild: null, clan: identity })).toBeUndefined();
  expect(visibleServerTag(user)).toMatchObject({ tag: "TREE", badge: "leaf" });
  for (const flags of [128, 256, 1024]) expect(visibleServerTag(user, { ...self, flags })).toBeUndefined();
  expect(visibleServerTag(user, { ...self, flags: 512 })?.tag).toBe("TREE");
});

test("a renamed tag cannot be adopted by a late response for the old name", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { primary_guild: identity } });
  const saving = saveProfile(ME.id, undefined, { primaryGuildId: "50" });
  emit("GUILD_UPDATE", { id: "50", profile: { ...guild.profile, tag: "SPAM" } });
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.primary_guild).toBeNull();
});

test("a mismatched identity, another account or a stale READY cannot confirm the tag", async () => {
  const save = () => saveProfile(ME.id, undefined, { primaryGuildId: "50" });
  for (const body of [{}, { primary_guild: { ...identity, identity_guild_id: "51" } }, { id: "1", primary_guild: identity }]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(save()).rejects.toThrow();
    expect(getCurrentUser()?.primary_guild).toBeNull();
  }
  service.request.mockResolvedValueOnce({ status: 200, body: { primary_guild: identity } });
  const pending = save();
  login();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.primary_guild).toBeNull();
});
