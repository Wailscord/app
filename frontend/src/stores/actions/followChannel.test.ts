import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { followChannel, getFollowDestinations, lastFollowDestination } from "./followChannel";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const source = G.lounge.ch.announcements;
const destination = { guildId: G.homelab.id, channelId: G.homelab.ch.alerts };
const allowWebhook = { id: ME.id, type: 1, allow: String(P.MANAGE_WEBHOOKS), deny: "0" };

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  const session = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(session);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(session));
});

afterEach(() => {
  emit("LOGOUT", {});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("following Lounge sends the webhook to the selected Homelab text channel and remembers it only for this account", async () => {
  const events: unknown[] = [];
  const unsubscribe = on("discord:dispatch", (event) => events.push(event));
  try {
    await followChannel(ME.id, source, destination);
    expect(service.request).toHaveBeenCalledWith("POST", `/channels/${source}/followers`, null, { webhook_channel_id: destination.channelId });
    expect(events).toContainEqual(expect.objectContaining({ t: "WEBHOOKS_UPDATE", d: { channel_id: destination.channelId, guild_id: destination.guildId } }));
    expect(lastFollowDestination(ME.id)).toEqual(destination);
    expect(lastFollowDestination("another-account")).toBeNull();
    await expect(followChannel(ME.id, source, destination)).rejects.toMatchObject({ status: 400 });
    expect(events).toHaveLength(1);
  } finally {
    unsubscribe();
  }
});

test("a channel-specific grant works without guild-level Manage Webhooks but never overrides missing visibility", async () => {
  const channelId = G.lounge.ch.events;
  emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [allowWebhook] });
  emit("CHANNEL_UPDATE", { id: G.lounge.ch.general, permission_overwrites: [{ ...allowWebhook, deny: String(P.VIEW_CHANNEL) }] });
  const choices = getFollowDestinations();
  expect(choices.get(G.lounge.id)?.channels.map((c) => c.id)).toEqual([channelId]);
  expect(choices.get(G.homelab.id)?.channels.map((c) => c.name)).toEqual(["general", "hardware", "networking", "alerts"]);
  emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [] });
  await expect(followChannel(ME.id, source, { guildId: G.lounge.id, channelId })).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
});

test("rechecks the source, destination type, guild, account and availability before sending", async () => {
  await expect(followChannel("previous-account", source, destination)).rejects.toThrow();
  await expect(followChannel(ME.id, source, { ...destination, guildId: G.lounge.id })).rejects.toThrow();
  await expect(followChannel(ME.id, G.lounge.ch.general, destination)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { id: destination.channelId, type: ChannelType.GUILD_ANNOUNCEMENT });
  await expect(followChannel(ME.id, source, destination)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { id: destination.channelId, type: ChannelType.GUILD_TEXT });
  emit("CHANNEL_UPDATE", { id: source, permission_overwrites: [{ ...allowWebhook, deny: String(P.VIEW_CHANNEL) }] });
  await expect(followChannel(ME.id, source, destination)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { id: source, permission_overwrites: [] });
  emit("GUILD_DELETE", { id: destination.guildId, unavailable: true });
  expect(getFollowDestinations().size).toBe(0);
  await expect(followChannel(ME.id, source, destination)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("denied, mismatched and stale responses cannot replace a confirmed destination", async () => {
  await followChannel(ME.id, source, destination);
  const other = { ...destination, channelId: G.homelab.ch.general };
  service.request.mockResolvedValueOnce({ status: 400, body: { code: 30007, message: "Too many webhooks" } });
  await expect(followChannel(ME.id, source, other)).rejects.toMatchObject({ code: 30007 });
  service.request.mockResolvedValueOnce({ status: 200, body: { channel_id: other.channelId, webhook_id: "123" } });
  await expect(followChannel(ME.id, source, other)).rejects.toThrow();
  const pending = followChannel(ME.id, source, other);
  emit("LOGOUT", {});
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(lastFollowDestination(ME.id)).toEqual(destination);
});

test("the mock refuses an inaccessible webhook destination even if a stale client offers it", async () => {
  const channelId = G.lounge.ch.events;
  emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [allowWebhook] });
  await expect(followChannel(ME.id, source, { guildId: G.lounge.id, channelId })).rejects.toMatchObject({ status: 403, code: 50013 });
  expect(lastFollowDestination(ME.id)).toBeNull();
});
