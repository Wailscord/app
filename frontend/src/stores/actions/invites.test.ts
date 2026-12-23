import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Guild } from "@/discord/types";
import { mockTransport, request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import "../index";
import { createInvite, fetchGuildInvites, inviteExpiration, revokeInvite } from "./invites";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const options = { max_age: 1800, max_uses: 2, temporary: true };
const channel = { id: "22", type: 0, name: "events", guild_id: "11" };

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation(request);
  emit("READY", {
    user: ME,
    guilds: [{ id: "11", name: "Invites", owner_id: "33", channels: [channel],
      roles: [{ id: "11", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CREATE_INSTANT_INVITE) }] }],
    private_channels: [],
  });
});

afterEach(() => { vi.useRealTimers(); emit("LOGOUT", {}); });

test("rejects stale targets, cross-server IDs and denied invite or view permissions before POST", async () => {
  await expect(createInvite("44", channel.id, options)).rejects.toThrow();
  for (const flag of [Permissions.VIEW_CHANNEL, Permissions.CREATE_INSTANT_INVITE]) {
    emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: "11", type: 0, allow: "0", deny: String(flag) }] });
    await expect(createInvite("11", channel.id, options)).rejects.toThrow();
  }
  emit("CHANNEL_UPDATE", { ...channel, type: 4, permission_overwrites: [] });
  await expect(createInvite("11", channel.id, options)).rejects.toThrow();
  emit("CHANNEL_DELETE", channel);
  await expect(createInvite("11", channel.id, options)).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("an invite response for a channel removed during generation is not offered for copying", async () => {
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { code: "sample", channel } });
  const pending = createInvite("11", channel.id, options);
  emit("CHANNEL_DELETE", channel);
  await expect(pending).rejects.toThrow();
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
});

test("failed generation and malformed responses cannot become copyable links", async () => {
  service.requestWithOptions.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(createInvite("11", channel.id, options)).rejects.toThrow("Denied");
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { channel } });
  await expect(createInvite("11", channel.id, options)).rejects.toThrow();
});

test("a member cannot list or revoke server invites without Manage Server", async () => {
  await expect(fetchGuildInvites("11")).rejects.toThrow();
  await expect(revokeInvite("11", "sample")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(request("GET", `/guilds/${G.lounge.id}/invites`, null, null).status).toBe(403);
});

test("mock channel lists isolate invite lifetimes and do not grant guild-wide access", () => {
  const { alerts, networking } = G.homelab.ch;
  const first = `/channels/${alerts}/invites`;
  const second = `/channels/${networking}/invites`;
  const link = request("POST", first, null, options).body as { code: string };
  const sibling = request("POST", second, null, options).body as { code: string };
  try {
    expect(request("GET", first, null, null).body).toMatchObject([{ ...options, code: link.code, uses: 0 }]);
    expect(request("POST", `/invites/${link.code}`, null, null).status).toBe(200);
    expect(request("GET", first, null, null).body).toMatchObject([{ code: link.code, uses: 1 }]);
    expect(request("DELETE", `/invites/${link.code}`, null, null).status).toBe(200);
    expect(request("GET", first, null, null).body).toEqual([]);
    expect(request("GET", second, null, null).body).toMatchObject([{ code: sibling.code, channel: { id: networking } }]);
    expect(request("GET", `/channels/${G.lounge.ch.general}/invites`, null, null).status).toBe(403);
  } finally {
    request("DELETE", `/invites/${link.code}`, null, null);
    request("DELETE", `/invites/${sibling.code}`, null, null);
  }
});

test("mock links honor settings, usage, expiry and revocation without intercepting ordinary invite codes", async () => {
  vi.useFakeTimers();
  const guild = request("POST", "/guilds", null, { name: "Local" }).body as Guild;
  try {
    emit("GUILD_CREATE", guild);
    const id = guild.system_channel_id;
    if (!id) throw new Error("Missing test server system channel");
    const link = await createInvite(guild.id, id, options);
    const path = `/invites/${link.code}`;
    expect(await fetchGuildInvites(guild.id)).toMatchObject([{ ...options, uses: 0, inviter: { id: ME.id }, channel: { id } }]);
    expect(inviteExpiration({ ...link, expires_at: undefined })).toBe(Date.now() + 1800000);
    expect(request("POST", path, null, null).status).toBe(200);
    expect((await fetchGuildInvites(guild.id))[0].uses).toBe(1);
    await mockTransport.call("DiscordService", "AcceptInvite", [link.code]);
    expect(request("GET", path, null, null).status).toBe(404);
    const timed = await createInvite(guild.id, id, options);
    vi.advanceTimersByTime(1800000);
    expect(request("GET", `/invites/${timed.code}`, null, null).status).toBe(404);
    const unlimited = await createInvite(guild.id, id, { max_age: 0, max_uses: 0, temporary: false });
    expect(inviteExpiration(unlimited)).toBeNull();
    service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
    await expect(revokeInvite(guild.id, unlimited.code)).rejects.toThrow("Denied");
    expect(await fetchGuildInvites(guild.id)).toMatchObject([{ code: unlimited.code }]);
    await revokeInvite(guild.id, unlimited.code);
    expect(await fetchGuildInvites(guild.id)).toEqual([]);
    expect(await mockTransport.call("DiscordService", "ResolveInvite", [unlimited.code])).toMatchObject({ status: 404 });
    expect(request("GET", "/invites/wailscord", null, null).body).toMatchObject({ guild: { id: G.lounge.id } });
  } finally { request("DELETE", `/guilds/${guild.id}`, null, null); }
});
