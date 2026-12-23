import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { Permissions } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { serverEngagementEditor, serverWidgetEditor } from "./serverEngagement";
import { editEngagement, engagementValues, messageMask, type GuildChanges } from "./serverEngagementPolicy";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const { id, ch } = G.homelab;
const path = `/guilds/${id}`;
const empty = { enabled: false, channel_id: null };
const manager = Permissions.MANAGE_GUILD | Permissions.CREATE_INSTANT_INVITE;
function grant(permissions: bigint) {
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(permissions | Permissions.VIEW_CHANNEL) } });
}
function guild() {
  const value = getGuild(id);
  if (!value) throw new Error("Missing test guild");
  return value;
}
function draft(changes: GuildChanges) { return { base: engagementValues(guild()), changes }; }
function loadWidget() {
  const editor = serverWidgetEditor(id, () => true);
  service.request.mockResolvedValueOnce({ status: 200, body: empty }).mockResolvedValueOnce({ status: 200, body: { id, visibility: 2 } });
  return editor.load().then((loaded) => ({ editor, loaded }));
}

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  emit("GUILD_UPDATE", { id, owner_id: U.nova.id, features: [], system_channel_id: ch.general, system_channel_flags: 128, member_count: 7 });
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: { id: ME.id }, roles: [] });
  grant(manager);
  service.request.mockReset();
});
afterEach(() => {
  useStreamerMode.setState({ enabled: false });
  emit("LOGOUT", {});
});

test("saving visible controls preserves unrelated flags and replaces opposite feed features without sending stale server metadata", async () => {
  const editor = serverEngagementEditor(id, () => true);
  emit("GUILD_UPDATE", { id, features: ["SUMMARIES_ENABLED_GA", "ACTIVITY_FEED_ENABLED_BY_USER"] });
  const changes = draft({ system_channel_flags: 136, activity: false, summaries: true });
  emit("GUILD_UPDATE", { id, features: [...guild().features, "ANIMATED_ICON"] });
  const patch = { system_channel_flags: 136, features: ["SUMMARIES_ENABLED_GA", "ANIMATED_ICON", "SUMMARIES_ENABLED_BY_USER", "ACTIVITY_FEED_DISABLED_BY_USER"] };
  service.request.mockResolvedValueOnce({ status: 200, body: { id, ...patch, name: "Stale" } });
  await editor.saveGuild(changes);
  expect(service.request).toHaveBeenCalledWith("PATCH", path, null, patch);
  expect(guild()).toMatchObject(patch);
  expect(guild().name).not.toBe("Stale");
});

test("member thresholds, existing suppressions, monetization and experiment gates are independent", () => {
  const large = { ...guild(), member_count: 10_000, system_channel_flags: 144 };
  expect(engagementValues(large).activity).toBe(false);
  expect(engagementValues({ ...large, member_count: 9999 }).activity).toBe(true);
  expect(messageMask(large, false, false)).toBe(31);
  expect(messageMask({ ...large, features: ["CREATOR_MONETIZABLE_PROVISIONAL"] }, false, false)).toBe(63);
  expect(messageMask({ ...large, features: ["CREATOR_MONETIZABLE", "CREATOR_MONETIZABLE_DISABLED"] }, true, true)).toBe(7711);
  const edit = editEngagement(large, undefined, { system_channel_flags: 128 });
  expect(editEngagement(large, edit, { system_channel_flags: 144 })).toBeUndefined();
  expect(editEngagement(large, edit, { system_channel_id: null })?.changes).toEqual({ system_channel_id: null });
});

test("an ineligible, conflicting or inaccessible edit never reaches a PATCH", async () => {
  const editor = serverEngagementEditor(id, () => true);
  for (const changes of [{ system_channel_flags: 0 }, { system_channel_flags: 640 }, { summaries: true },
    { afk_channel_id: ch.general }, { system_channel_id: G.lounge.ch.general }, { afk_timeout: 61 }, { default_message_notifications: 3 }]) {
    await expect(editor.saveGuild(draft(changes))).rejects.toThrow();
  }
  const stale = draft({ system_channel_flags: 129 });
  emit("GUILD_UPDATE", { id, system_channel_flags: 130 });
  await expect(editor.saveGuild(stale)).rejects.toThrow();
  grant(Permissions.VIEW_AUDIT_LOG);
  await expect(editor.saveGuild(draft({ system_channel_id: null }))).rejects.toThrow();
  await expect(serverWidgetEditor(id, () => true).load()).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("gateway changes and replacement sessions win over older HTTP responses", async () => {
  const editor = serverEngagementEditor(id, () => true);
  service.request.mockResolvedValueOnce({ status: 200, body: { id, system_channel_flags: 129 } });
  const pending = editor.saveGuild(draft({ system_channel_flags: 129 }));
  emit("GUILD_UPDATE", { id, system_channel_flags: 130 });
  await expect(pending).rejects.toThrow();
  expect(guild().system_channel_flags).toBe(130);
  emit("READY", buildSnapshot(createState()));
  await expect(editor.saveGuild(draft({ system_channel_id: null }))).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("a successful first step stays saved when a widget changed elsewhere, and an invite requires its own permission", async () => {
  const { editor, loaded } = await loadWidget();
  expect(loaded.visible).toBe(false);
  const next = { ...loaded, value: { enabled: true, channel_id: ch.general } };
  service.request.mockResolvedValueOnce({ status: 200, body: { id, default_message_notifications: 0 } });
  await serverEngagementEditor(id, () => true).saveGuild(draft({ default_message_notifications: 0 }));
  service.request.mockResolvedValueOnce({ status: 200, body: { enabled: true, channel_id: ch.alerts } });
  await expect(editor.save(next)).rejects.toThrow();
  grant(Permissions.MANAGE_GUILD);
  await expect(editor.save(next)).rejects.toThrow();
  expect(service.request.mock.calls.filter(([method]) => method === "PATCH")).toHaveLength(1);
  expect(guild().default_message_notifications).toBe(0);
});

test("a failed widget write keeps the invite selection retryable without resending the profile", async () => {
  const { editor, loaded } = await loadWidget();
  const value = { enabled: true, channel_id: ch.general };
  const draft = { ...loaded, value };
  service.request.mockResolvedValueOnce({ status: 200, body: empty }).mockResolvedValueOnce({ status: 429, body: {} });
  await expect(editor.save(draft)).rejects.toMatchObject({ status: 429 });
  service.request.mockResolvedValueOnce({ status: 200, body: empty }).mockResolvedValueOnce({ status: 200, body: value });
  const result = await editor.save(draft);
  expect(result.original).toEqual(value);
  expect(service.request).toHaveBeenLastCalledWith("PATCH", `${path}/widget`, null, value);
  await expect(editor.save(draft)).rejects.toThrow();
});

test("streamer mode prevents widget reads and discards a late response before a write", async () => {
  const { editor, loaded } = await loadWidget();
  service.request.mockResolvedValueOnce({ status: 200, body: empty });
  const save = editor.save({ ...loaded, value: { enabled: true, channel_id: null } });
  useStreamerMode.setState({ enabled: true });
  await expect(save).rejects.toThrow();
  await expect(editor.load()).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(3);
  expect(service.request.mock.calls.some(([method]) => method === "PATCH")).toBe(false);
});

test("disabling a published Hub also unpublishes it without rewriting the guild", async () => {
  const editor = serverEngagementEditor(id, () => true);
  const before = { enabled: true, publish_status: 1 } as const;
  const settings = { enabled: false, publish_status: 0 };
  emit("GUILD_UPDATE", { id, guild_space_settings: before });
  service.request.mockResolvedValueOnce({ status: 200, body: settings });
  await editor.saveHub(before, false);
  expect(service.request).toHaveBeenCalledWith("PATCH", `${path}/space/settings`, null, settings);
  expect(guild().guild_space_settings).toEqual(settings);
  await expect(editor.saveHub(before, false)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});
