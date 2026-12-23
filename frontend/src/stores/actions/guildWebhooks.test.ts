import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { removeApplicationWebhooks } from "@/platform/mock/rest/guildWebhooks";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { Permissions as P } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { followChannel } from "./followChannel";
import { canManageChannelIntegrations, canManageGuildWebhooks, groupWebhooks, openGuildWebhooks, webhookChannels } from "./guildWebhooks";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const { id, ch } = G.homelab;
const create = { channel_id: ch.alerts, name: "Deploys" };
const abort = { name: "AbortError" };
const deny = (channelId: string, permission: bigint) => emit("CHANNEL_UPDATE", {
  id: channelId, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(permission) }],
});

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  const session = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(session);
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset();
  prompt.mockReset();
  emit("READY", buildSnapshot(session));
});

afterEach(() => {
  emit("LOGOUT", {});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("create, rename, move and delete persist only confirmed webhook changes", async () => {
  const panel = openGuildWebhooks(id, () => true);
  await panel.list();
  const row = await panel.save(create);
  if (!row) throw new Error("Missing created webhook");
  expect(panel.canCopy(row)).toBe(false);
  await expect(panel.save({ ...create, name: "Discord" }, row)).rejects.toMatchObject({ status: 400, code: 50035 });
  expect(panel.snapshot()).toContainEqual(expect.objectContaining(create));
  const updated = await panel.save({ channel_id: ch.networking, name: "Network" }, row);
  expect(updated).toMatchObject({ id: row.id, name: "Network", channel_id: ch.networking });
  await expect(panel.remove(row)).rejects.toMatchObject(abort);
  const saved = (await panel.list()).find((hook) => hook.id === row.id);
  expect(saved).toEqual(updated);
  if (!saved) throw new Error("Missing updated webhook");
  await panel.remove(saved);
  expect(await panel.list()).not.toContainEqual(expect.objectContaining({ id: row.id }));
});

test("follow creates the management entry and moving and unfollowing free both destinations", async () => {
  const panel = openGuildWebhooks(id, () => true);
  const source = G.lounge.ch.announcements;
  const destination = { guildId: id, channelId: ch.alerts };
  await followChannel(ME.id, source, destination);
  const { followed } = groupWebhooks(await panel.list(), webhookChannels(id), new Set());
  const row = followed.find((hook) => hook.channel_id === ch.alerts);
  if (!row) throw new Error("Follow was not listed");
  expect(row.source_channel?.id).toBe(source);
  await expect(panel.save({ channel_id: ch.vc_lounge, name: "News" }, row)).rejects.toMatchObject(abort);
  const moved = await panel.save({ channel_id: ch.networking, name: "News" }, row);
  if (!moved) throw new Error("Missing moved webhook");
  await followChannel(ME.id, source, destination);
  const next = { guildId: id, channelId: ch.networking };
  await expect(followChannel(ME.id, source, next)).rejects.toMatchObject({ status: 400 });
  await panel.remove(moved);
  await followChannel(ME.id, source, next);
  expect(await panel.list()).not.toContainEqual(expect.objectContaining({ id: moved.id }));
});

test("app webhooks stay separate, and removal leaves custom webhooks and followers intact", async () => {
  const guildId = G.lounge.id;
  emit("GUILD_UPDATE", { id: guildId, owner_id: ME.id });
  const guild = G.lounge.properties;
  const previous = guild.owner_id;
  guild.owner_id = ME.id;
  try {
    const panel = openGuildWebhooks(guildId, () => true);
    const applications = new Set([U.pingu.id]);
    const groups = groupWebhooks(await panel.list(), webhookChannels(guildId), applications);
    expect(groups.applications.get(U.pingu.id)?.map((row) => row.name)).toEqual(["Pingu"]);
    expect(groups.custom.map((row) => row.name)).toEqual(["Release Notes"]);
    removeApplicationWebhooks(state.mockState(), guildId, U.pingu.id);
    const remaining = groupWebhooks(await panel.list(), webhookChannels(guildId), applications);
    expect(remaining.applications.size).toBe(0);
    expect(remaining.custom).toEqual(groups.custom);
    expect(remaining.followed).toEqual(groups.followed);
  } finally { guild.owner_id = previous; }
});

test("a channel grant alone cannot load guild secrets, and revoked source and target rights block writes", async () => {
  const panel = openGuildWebhooks(id, () => true);
  const rows = await panel.list();
  const row = rows.find((hook) => hook.channel_id === ch.alerts);
  if (!row) throw new Error("Missing source");
  emit("GUILD_UPDATE", { id, owner_id: U.otto.id });
  emit("CHANNEL_UPDATE", { id: ch.alerts, permission_overwrites: [{ id: ME.id, type: 1, allow: String(P.MANAGE_WEBHOOKS), deny: "0" }] });
  await expect(panel.list()).rejects.toMatchObject(abort);
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(P.MANAGE_WEBHOOKS | P.VIEW_CHANNEL) } });
  deny(ch.networking, P.MANAGE_WEBHOOKS);
  await expect(panel.save({ ...create, channel_id: ch.networking }, row)).rejects.toMatchObject(abort);
  await expect(panel.save({ ...create, channel_id: G.lounge.ch.general }, row)).rejects.toMatchObject(abort);
  deny(ch.alerts, P.VIEW_CHANNEL);
  expect(groupWebhooks(rows, webhookChannels(id), new Set()).custom).toEqual([]);
  await expect(panel.remove(row)).rejects.toMatchObject(abort);
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("a channel grant lists only its own hooks, creates there and drops hooks moved out of scope", async () => {
  emit("GUILD_UPDATE", { id, owner_id: U.otto.id });
  for (const channelId of [ch.alerts, ch.networking]) emit("CHANNEL_UPDATE", {
    id: channelId, permission_overwrites: [{ id: ME.id, type: 1, allow: String(P.VIEW_CHANNEL | P.MANAGE_WEBHOOKS), deny: "0" }],
  });
  const channel = getChannel(ch.alerts);
  if (!channel) throw new Error("Missing alerts channel");
  expect(canManageChannelIntegrations(channel)).toBe(true);
  expect(canManageGuildWebhooks(id)).toBe(false);
  const panel = openGuildWebhooks(id, () => true, ch.alerts);
  const rows = await panel.list();
  expect(rows.map((row) => row.channel_id)).toEqual([ch.alerts]);
  expect(service.request.mock.calls).toEqual([["GET", `/channels/${ch.alerts}/webhooks`, null, undefined]]);
  await expect(panel.save({ ...create, channel_id: ch.networking })).rejects.toMatchObject(abort);
  const created = await panel.save(create);
  if (!created) throw new Error("Missing newly created webhook");
  expect(panel.canCopy(created)).toBe(false);
  const moved = await panel.save({ ...create, channel_id: ch.networking }, created);
  if (!moved) throw new Error("Missing moved webhook");
  expect(panel.snapshot()).toEqual(rows);
  await expect(panel.remove(moved)).rejects.toMatchObject(abort);
  const other = openGuildWebhooks(id, () => true, ch.networking);
  const target = (await other.list()).find((row) => row.id === created.id);
  if (!target) throw new Error("Moved webhook not in destination");
  await other.remove(target);
  expect(await other.list()).not.toContainEqual(target);
});

test("unlink-only users see integrations without reading webhooks and lose the tab without send permission", async () => {
  emit("GUILD_UPDATE", { id, owner_id: U.otto.id });
  emit("CHANNEL_UPDATE", { id: ch.alerts, linked_lobby: { application_id: U.pingu.id },
    permission_overwrites: [{ id: ME.id, type: 1, allow: String(P.VIEW_CHANNEL | P.SEND_MESSAGES | P.MANAGE_CHANNELS), deny: String(P.MANAGE_WEBHOOKS) }] });
  const channel = getChannel(ch.alerts);
  if (!channel) throw new Error("Missing linked channel");
  expect(canManageChannelIntegrations(channel)).toBe(true);
  const panel = openGuildWebhooks(id, () => true, ch.alerts);
  await expect(panel.list()).rejects.toMatchObject(abort);
  await expect(panel.save(create)).rejects.toMatchObject(abort);
  emit("CHANNEL_UPDATE", { id: ch.alerts,
    permission_overwrites: [{ id: ME.id, type: 1, allow: String(P.VIEW_CHANNEL | P.MANAGE_CHANNELS), deny: String(P.SEND_MESSAGES | P.MANAGE_WEBHOOKS) }] });
  expect(canManageChannelIntegrations(channel)).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
});

test("app, vocal and thread-parent channels support integrations but threads, categories and report channels do not", () => {
  const channel = getChannel(ch.alerts);
  if (!channel) throw new Error("Missing alerts channel");
  for (const type of [ChannelType.GUILD_APP, ChannelType.GUILD_VOICE, ChannelType.GUILD_STAGE_VOICE,
    ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA, ChannelType.GUILD_ANNOUNCEMENT] as const) {
    emit("CHANNEL_UPDATE", { id: ch.alerts, type });
    expect(canManageChannelIntegrations({ ...channel, type })).toBe(true);
  }
  for (const type of [ChannelType.PUBLIC_THREAD, ChannelType.GUILD_CATEGORY, ChannelType.GUILD_DIRECTORY] as const) {
    emit("CHANNEL_UPDATE", { id: ch.alerts, type });
    expect(canManageChannelIntegrations({ ...channel, type })).toBe(false);
  }
  emit("CHANNEL_UPDATE", { id: ch.alerts, type: channel.type, flags: 1 << 19 });
  expect(canManageChannelIntegrations(channel)).toBe(false);
});

test("a channel reply cannot smuggle another channel's hooks or retain credentials after a move", async () => {
  const panel = openGuildWebhooks(id, () => true, ch.alerts);
  const row = { ...create, id: "123", type: 1, guild_id: id, avatar: null, token: "offline-only" };
  service.request.mockResolvedValueOnce({ status: 200, body: [row, { ...row, id: "124", channel_id: ch.networking }] });
  await expect(panel.list()).rejects.toMatchObject({ status: 400 });
  expect(panel.snapshot()).toEqual([]);
  service.request.mockResolvedValueOnce({ status: 200, body: [row] });
  const [source] = await panel.list();
  expect(panel.canCopy(source)).toBe(true);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...row, channel_id: ch.networking } });
  const moved = await panel.save({ ...create, channel_id: ch.networking }, source);
  if (!moved) throw new Error("Missing confirmation");
  expect(panel.canCopy(moved)).toBe(false);
  await expect(panel.copy(source)).rejects.toMatchObject(abort);
  expect(panel.snapshot()).toEqual([]);
});

test("an authoritative denial invalidates a channel snapshot before the local overwrite arrives", async () => {
  const panel = openGuildWebhooks(id, () => true, ch.alerts);
  const [source] = await panel.list();
  service.request.mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  await expect(panel.list()).rejects.toMatchObject({ status: 403 });
  expect(panel.snapshot()).toEqual([]);
  await expect(panel.remove(source)).rejects.toMatchObject(abort);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("a refresh after deletion cannot reuse an unfinished pre-delete channel read", async () => {
  const panel = openGuildWebhooks(id, () => true, ch.alerts);
  const rows = await panel.list();
  let release!: () => void;
  service.request.mockImplementationOnce(() => new Promise((resolve) => {
    release = () => resolve({ status: 200, body: rows });
  }));
  const stale = panel.list();
  await panel.remove(rows[0]);
  const fresh = panel.list();
  release();
  await expect(stale).rejects.toMatchObject(abort);
  expect(await fresh).toEqual([]);
  expect(panel.snapshot()).toEqual([]);
});

test("a channel move rechecks destination overwrites after a challenge", async () => {
  emit("GUILD_UPDATE", { id, owner_id: U.otto.id });
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(P.MANAGE_WEBHOOKS | P.VIEW_CHANNEL) } });
  const panel = openGuildWebhooks(id, () => true, ch.alerts);
  const [row] = await panel.list();
  const ticket = "offline-challenge";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    deny(ch.networking, P.MANAGE_WEBHOOKS);
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(panel.save({ ...create, channel_id: ch.networking }, row)).rejects.toMatchObject(abort);
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(panel.snapshot()).toEqual([row]);
});

test("a permission change during MFA prevents retrying the original request", async () => {
  const panel = openGuildWebhooks(id, () => true);
  const ticket = "offline-challenge";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("GUILD_UPDATE", { id, owner_id: U.otto.id });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(panel.save(create)).rejects.toMatchObject(abort);
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(panel.snapshot()).toEqual([]);
});

test("closing or replacing the gateway rejects late results and forbids old panel writes", async () => {
  let mounted = true;
  const closed = openGuildWebhooks(id, () => mounted);
  const read = closed.list();
  mounted = false;
  await expect(read).rejects.toMatchObject(abort);
  expect(closed.snapshot()).toEqual([]);
  const panel = openGuildWebhooks(id, () => true);
  const saving = panel.save(create);
  emit("READY", buildSnapshot(state.mockState()));
  await expect(saving).rejects.toMatchObject(abort);
  await expect(panel.save(create)).rejects.toMatchObject(abort);
  expect(panel.snapshot()).toEqual([]);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("credentials stay outside the UI model and clipboard access expires on permission loss", async () => {
  const panel = openGuildWebhooks(id, () => true);
  const marker = crypto.randomUUID();
  const response = { ...create, id: "123", type: 1, guild_id: id, avatar: null, token: marker, url: marker };
  service.request.mockResolvedValueOnce({ status: 200, body: [response] });
  let copies = 0;
  vi.stubGlobal("navigator", { clipboard: { async writeText(value: string) {
    if (value !== `https://discord.com/api/webhooks/123/${marker}`) throw new Error("Unexpected clipboard content");
    copies++;
  } } });
  const [row] = await panel.list();
  expect(JSON.stringify(row).includes(marker)).toBe(false);
  expect(panel.canCopy(row)).toBe(true);
  expect(copies).toBe(0);
  await panel.copy(row);
  emit("GUILD_UPDATE", { id, owner_id: U.otto.id });
  await expect(panel.copy(row)).rejects.toMatchObject(abort);
  expect(copies).toBe(1);
});

test("dismissing a nested editor while a request is pending prevents a late commit", async () => {
  const panel = openGuildWebhooks(id, () => true);
  const rows = await panel.list();
  let active = true;
  const saving = panel.save({ ...create, name: "Changed" }, rows[0], () => active);
  active = false;
  await expect(saving).rejects.toMatchObject(abort);
  expect(panel.snapshot()).toEqual(rows);
});

test("a malformed or cross-guild reply never replaces a confirmed webhook", async () => {
  const panel = openGuildWebhooks(id, () => true);
  const rows = await panel.list();
  const row = rows[0];
  service.request.mockResolvedValueOnce({ status: 200, body: { ...row, guild_id: G.lounge.id } });
  await expect(panel.save(create, row)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { message: "not a deletion" } });
  await expect(panel.remove(row)).rejects.toThrow();
  expect(panel.snapshot()).toEqual(rows);
});
