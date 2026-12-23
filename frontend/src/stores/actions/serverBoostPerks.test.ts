import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Permissions } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { loadBoostVanity, saveBoostPerks } from "./serverBoostPerks";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (s: string) => s }));
const id = "716803198156800000", path = `/guilds/${id}`;
const features = ["VANITY_URL", "BANNER", "INVITE_SPLASH"];
const before = { banner: "old", splash: null, premium_progress_bar_enabled: false };
const toggle = { before, patch: { premium_progress_bar_enabled: true } };
const banner = { before, patch: { banner: "data:image/png;base64,iVBORw0KGgo=" } };
const gif = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const result = (body: unknown) => ({ status: 200, body });
let live: boolean;
const open = () => privatePanelSession(() => live);
const edit = () => ({ before: "workshop", code: "Crafters", saved: vi.fn() });

function ready(grant = Permissions.ADMINISTRATOR) {
  emit("READY", { user: { id: "1", nsfw_allowed: true }, session_id: "a", auth_session_id_hash: "a",
    guilds: [{ id, owner_id: "2", name: "Workshop", channels: [], features, ...before, vanity_url_code: "workshop", premium_tier: 3,
      roles: [{ id, permissions: String(grant | Permissions.VIEW_CHANNEL) }],
      members: [{ user_id: "1", roles: [], joined_at: "2026-01-01" }] }] });
}

beforeEach(() => {
  live = true;
  ready();
  request.mockReset();
});
afterEach(() => {
  useStreamerMode.setState({ enabled: false });
  emit("LOGOUT", null);
});

test("tier, audit access and Manage Server never substitute for individual perk grants", async () => {
  ready(Permissions.VIEW_AUDIT_LOG);
  await expect(saveBoostPerks(open(), id, toggle)).rejects.toThrow();
  ready(Permissions.MANAGE_GUILD);
  await expect(loadBoostVanity(open(), id)).rejects.toThrow();
  await expect(saveBoostPerks(open(), id, toggle, edit())).rejects.toThrow();
  await expect(saveBoostPerks(open(), id, { before, patch: { banner: gif } })).rejects.toThrow();
  emit("GUILD_UPDATE", { id, features: [] });
  await expect(saveBoostPerks(open(), id, banner)).rejects.toThrow();
  await expect(saveBoostPerks(open(), id, { before, patch: { splash: gif } })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(result({ id, ...toggle.patch, name: "stale", banner: "stale" }));
  await saveBoostPerks(open(), id, toggle);
  expect(request).toHaveBeenCalledWith("PATCH", path, null, toggle.patch);
  expect(getGuild(id)).toMatchObject({ name: "Workshop", banner: "old", ...toggle.patch });
});

test("streamer mode and an expired web-page-only link never expose an invite or submit edits", async () => {
  const session = open();
  useStreamerMode.setState({ enabled: true, hideInstantInvites: true });
  await expect(loadBoostVanity(session, id)).rejects.toThrow();
  await expect(saveBoostPerks(session, id, undefined, edit())).rejects.toThrow();
  useStreamerMode.setState({ enabled: false });
  emit("GUILD_UPDATE", { id, features: ["GUILD_WEB_PAGE_VANITY_URL"] });
  await expect(loadBoostVanity(session, id)).rejects.toThrow();
  await expect(saveBoostPerks(session, id, undefined, edit())).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("a link committed before a failed guild PATCH stays committed and is not resubmitted on retry", async () => {
  const session = open(), vanity = edit();
  request.mockResolvedValueOnce(result({ code: "workshop", uses: 14 }));
  expect(await loadBoostVanity(session, id)).toMatchObject({ code: "workshop", uses: 14 });
  request.mockResolvedValueOnce(result({ code: "crafters", uses: 0 })).mockResolvedValueOnce({ status: 429, body: {} });
  await expect(saveBoostPerks(session, id, toggle, vanity)).rejects.toMatchObject({ status: 429 });
  expect(vanity.saved).toHaveBeenCalledWith(expect.objectContaining({ code: "crafters", uses: 0 }));
  expect(getGuild(id)).toMatchObject({ vanity_url_code: "crafters", premium_progress_bar_enabled: false });
  request.mockResolvedValueOnce(result({ id, ...toggle.patch }));
  await saveBoostPerks(session, id, toggle);
  expect(request.mock.calls.filter(([method]) => method === "PATCH")).toEqual([
    ["PATCH", `${path}/vanity-url`, null, { code: "Crafters" }], ["PATCH", path, null, toggle.patch], ["PATCH", path, null, toggle.patch],
  ]);
  expect(getGuild(id)?.premium_progress_bar_enabled).toBe(true);
});

test("a failed or invalid vanity never submits the guild patch, and empty code removes an invite", async () => {
  const session = open(), vanity = edit();
  for (const code of ["a/b", "not valid", "a".repeat(26)]) await expect(saveBoostPerks(session, id, toggle, { ...vanity, code })).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce({ status: 400, body: { code: 20040, message: "private code" } });
  await expect(saveBoostPerks(session, id, toggle, vanity)).rejects.toMatchObject({ code: 20040, message: "HTTP 400" });
  expect(request).toHaveBeenCalledTimes(1);
  expect(vanity.saved).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(result({ code: null, uses: 0 }));
  await saveBoostPerks(session, id, undefined, { ...vanity, code: "" });
  expect(request).toHaveBeenLastCalledWith("PATCH", `${path}/vanity-url`, null, { code: "" });
  expect(getGuild(id)?.vanity_url_code).toBeNull();
});

test("concurrent gateway changes survive stale responses, while matching echoes are accepted", async () => {
  const session = open();
  request.mockResolvedValueOnce(result({ id, banner: "accepted" }));
  const saving = saveBoostPerks(session, id, banner);
  emit("GUILD_UPDATE", { id, banner: "newer" });
  await expect(saving).rejects.toThrow();
  await expect(saveBoostPerks(session, id, banner)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  expect(getGuild(id)?.banner).toBe("newer");
  request.mockResolvedValueOnce(result({ id, banner: "accepted" }));
  const echo = saveBoostPerks(session, id, { ...banner, before: { ...before, banner: "newer" } });
  emit("GUILD_UPDATE", { id, banner: "accepted", name: "Renamed" });
  await echo;
  expect(getGuild(id)).toMatchObject({ banner: "accepted", name: "Renamed" });
});

test("a failed response cannot publish a raw image, a different guild's image, or a stale code", async () => {
  const session = open(), vanity = edit();
  request.mockResolvedValueOnce(result({ id, banner: banner.patch.banner }))
    .mockResolvedValueOnce(result({ id: "998", banner: "other" }))
    .mockResolvedValueOnce(result({ code: "crafters", uses: 0 }));
  await expect(saveBoostPerks(session, id, banner)).rejects.toThrow();
  await expect(saveBoostPerks(session, id, banner)).rejects.toThrow();
  const pending = saveBoostPerks(session, id, toggle, vanity);
  emit("GUILD_UPDATE", { id, vanity_url_code: "replacement" });
  await expect(pending).rejects.toThrow();
  expect(vanity.saved).not.toHaveBeenCalled();
  expect(getGuild(id)).toMatchObject({ ...before, vanity_url_code: "replacement" });
  expect(request).toHaveBeenCalledTimes(3);
});

test("replacing the connection, closing the editor or losing permissions drops delayed results", async () => {
  const session = open();
  request.mockResolvedValueOnce(result({ code: "delayed", uses: 0 }));
  const loading = loadBoostVanity(session, id);
  useStreamerMode.setState({ enabled: true });
  await expect(loading).rejects.toThrow();
  expect(getGuild(id)?.vanity_url_code).toBe("workshop");
  request.mockResolvedValueOnce(result({ id, ...toggle.patch }));
  const pending = saveBoostPerks(session, id, toggle);
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(Permissions.VIEW_CHANNEL) } });
  await expect(pending).rejects.toThrow();
  expect(getGuild(id)?.premium_progress_bar_enabled).toBe(false);
  ready();
  await expect(saveBoostPerks(session, id, toggle)).rejects.toThrow();
  live = false;
  await expect(saveBoostPerks(open(), id, toggle)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});
