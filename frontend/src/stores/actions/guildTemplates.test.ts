import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions } from "@/utils/permissions";
import { getGuildChannels } from "../channel";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { createGuildChannel } from "./channels";
import { guildPresets } from "./guildPresets";
import { createGuild } from "./guilds";
import { canManageTemplate, guildTemplate, resolveGuildTemplate, useTemplateLinks, watchTemplateLink } from "./guildTemplates";
import { saveOverwrite } from "./overwrites";

type Reply = ReturnType<typeof request>;
const service = vi.hoisted(() => ({ request: vi.fn<(...args: Parameters<typeof request>) => Reply | Promise<Reply>>() }));
vi.mock("@/platform/native", () => ({ DiscordService: service }));

let source: Guild;
const create = { action: "create", name: "Campus club", description: "Planning space" } as const;

beforeEach(async () => {
  service.request.mockReset().mockImplementation(request);
  emit("READY", { user: ME, guilds: [] });
  const club = guildPresets().find((preset) => preset.id === "SCHOOL_CLUB");
  assert(club);
  source = await createGuild("Campus", club);
});

afterEach(() => {
  request("DELETE", `/guilds/${source.id}`, null, null);
  emit("LOGOUT", null);
});

test("editing a template doesn't publish channel changes until sync, deleting revokes the link", async () => {
  expect(await guildTemplate(source.id)).toBeNull();
  const saved = await guildTemplate(source.id, create);
  assert(saved);
  const { code } = saved;
  await createGuildChannel(source.id, "planning", ChannelType.GUILD_TEXT);
  const changed = await guildTemplate(source.id, { action: "edit", code, name: "Studio", description: "" });
  expect(changed).toMatchObject({ is_dirty: true, name: "Studio", description: "" });
  expect(useTemplateLinks.getState().templates.get(code)?.name).toBe("Studio");
  const before = await resolveGuildTemplate(code);
  expect(before.serialized_source_guild.channels.some((c) => c.name === "planning")).toBe(false);
  expect(await guildTemplate(source.id, { action: "sync", code })).toMatchObject({ is_dirty: false });
  const after = await resolveGuildTemplate(code);
  expect(after.serialized_source_guild.channels.some((c) => c.name === "planning")).toBe(true);
  await guildTemplate(source.id, { action: "delete", code });
  expect(useTemplateLinks.getState().templates.get(code)).toBeNull();
  await expect(resolveGuildTemplate(code)).rejects.toMatchObject({ status: 404 });
  await expect(createGuild("Copy", code)).rejects.toMatchObject({ status: 404 });
});

test("shared layouts remap role overwrites, categories, system channel and both meeting rooms", async () => {
  const general = getGuildChannels(source.id).find((c) => c.name === "general");
  assert(general);
  const officer = source.roles[1];
  await saveOverwrite(general.id, { id: officer.id, type: 0 }, { SEND_MESSAGES: "deny" });
  const saved = await guildTemplate(source.id, create);
  assert(saved);
  const copy = await createGuild("New campus", saved.code);
  try {
    const channels = getGuildChannels(copy.id);
    const rooms = channels.filter((c) => c.name?.startsWith("Meeting Room"));
    expect(new Set(rooms.map((c) => c.id)).size).toBe(2);
    expect(rooms[0].parent_id).toBe(rooms[1].parent_id);
    expect(channels.find((c) => c.id === rooms[0].parent_id)?.type).toBe(ChannelType.GUILD_CATEGORY);
    expect(copy.roles[1].id).not.toBe(officer.id);
    expect(channels.find((c) => c.id === copy.system_channel_id)).toMatchObject({
      name: "general", permission_overwrites: [{ id: copy.roles[1].id, type: 0, deny: String(Permissions.SEND_MESSAGES) }],
    });
    expect(useTemplateLinks.getState().templates.get(saved.code)?.usage_count).toBe(1);
    expect((await guildTemplate(source.id))?.usage_count).toBe(1);
  } finally { request("DELETE", `/guilds/${copy.id}`, null, null); }
});

test("a hidden channel blocks an otherwise authorized manager, including an in-flight response", async () => {
  const room = await createGuildChannel(source.id, "private", ChannelType.GUILD_TEXT, null, true);
  const saved = await guildTemplate(source.id, create);
  assert(saved);
  const loading = guildTemplate(source.id);
  const permissions = String(Permissions.MANAGE_GUILD | Permissions.VIEW_CHANNEL);
  emit("GUILD_UPDATE", { id: source.id, owner_id: U.rhea.id, roles: [{ ...source.roles[0], permissions }] });
  await expect(loading).rejects.toThrow(/see all channels/i);
  service.request.mockClear();
  await expect(guildTemplate(source.id, { action: "delete", code: saved.code })).rejects.toThrow(/see all channels/i);
  expect(service.request).not.toHaveBeenCalled();
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [] });
  expect(canManageTemplate(source.id)).toBe(true);
  emit("GUILD_DELETE", { id: source.id, unavailable: true });
  expect(canManageTemplate(source.id)).toBe(false);
});

test("the next session cannot receive the previous account's preview or new guild", async () => {
  const saved = await guildTemplate(source.id, create);
  assert(saved);
  const preview = resolveGuildTemplate(saved.code);
  service.request.mockReturnValueOnce({ status: 201, body: { id: "789", name: "Private" } });
  const creating = createGuild("Private", saved.code);
  emit("READY", { user: U.rhea, guilds: [] });
  await expect(preview).rejects.toMatchObject({ name: "AbortError" });
  await expect(creating).rejects.toMatchObject({ name: "AbortError" });
  expect(getGuild("789")).toBeUndefined();
});

test("template previews share a lookup, cancel unseen work and discard stale session responses", async () => {
  service.request.mockClear();
  const visible = () => true;
  watchTemplateLink("garden", visible)?.();
  watchTemplateLink("garden", visible);
  watchTemplateLink("garden", visible);
  watchTemplateLink("hidden", visible)?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/guilds/templates/garden", null, undefined);
  expect(useTemplateLinks.getState().templates.get("garden")?.name).toBe("Pixel Garden");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
  watchTemplateLink("garden", visible);
  await Promise.resolve();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "another" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(useTemplateLinks.getState().templates.has("garden")).toBe(false);
});

test("a late preview cannot restore a revoked template", async () => {
  const saved = await guildTemplate(source.id, create);
  assert(saved);
  const { code } = saved;
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replaced" });
  let release!: () => void;
  const delay = new Promise<void>((resolve) => { release = resolve; });
  service.request.mockImplementationOnce(async () => { await delay; return { status: 200, body: saved }; });
  watchTemplateLink(code, () => true);
  await Promise.resolve();
  await guildTemplate(source.id, { action: "delete", code });
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(useTemplateLinks.getState().templates.get(code)).toBeNull();
});

test("a partial creation response doesn't erase the gateway's channels or roles", async () => {
  service.request.mockImplementationOnce(() => {
    emit("GUILD_CREATE", { ...source, id: "789", name: "From gateway", channels: [{ id: "790", type: 0, name: "announcements" }] });
    return { status: 201, body: { id: "789", name: "From REST" } };
  });
  await createGuild("Club", "garden");
  expect(getGuild("789")?.name).toBe("From gateway");
  expect(getGuildChannels("789").map((c) => c.name)).toEqual(["announcements"]);
});

test("a code cannot escape the template endpoint or resolve to another template", async () => {
  service.request.mockClear();
  for (const code of ["../users", "a%2fb", "a?query", "a".repeat(129)]) {
    await expect(resolveGuildTemplate(code)).rejects.toThrow(/invalid server template/i);
    await expect(createGuild("Studio", code)).rejects.toThrow(/invalid server template/i);
  }
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockReturnValueOnce(request("GET", "/guilds/templates/garden", null, null));
  await expect(resolveGuildTemplate("studio")).rejects.toThrow(/invalid server template/i);
});
