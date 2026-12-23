import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { channelInviteSession, fetchGuildInvites } from "./invites";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const user = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const guildId = "50";
const channel = { id: "55", name: "lounge", guild_id: guildId, type: ChannelType.GUILD_TEXT };
const manage = P.VIEW_CHANNEL | P.MANAGE_CHANNELS;
const create = manage | P.CREATE_INSTANT_INVITE;
const options = { max_age: 1800, max_uses: 5, temporary: true };
const now = Date.UTC(2026, 9, 3);
const link = { code: "sample", channel, uses: 2, created_at: new Date(now).toISOString(), ...options };
const active = () => true;
const path = "/channels/55/invites";
const abort = { name: "AbortError" };
const challenge = { status: 401, body: { code: 60003, mfa: { ticket: "offline", methods: [{ type: "totp" }] } } };
const proof = { ticket: "offline", mfa_type: "totp", data: "offline" };

function ready(grants = create, features: string[] = []) {
  const guest = murmurhash3("2023-02_guest_voice_invites");
  emit("READY", { user, session_id: "session", auth_session_id_hash: "hash",
    apex_experiments: { assignments: { 1: { [user.id]: { assignments: [[guest, 0, 8]] } } } },
    guilds: [{ id: guildId, name: "Local", owner_id: "20", features, experiments: { assignments: [[guest, 1]] },
      roles: [{ id: guildId, position: 0, permissions: String(P.CONNECT) }, { id: "13", position: 4, permissions: String(grants) },
        { id: "14", position: 2, permissions: "0" }, { id: "15", position: 3, permissions: "0", managed: true },
        { id: "16", position: 1, permissions: "0", tags: { guild_connections: null } }],
      members: [{ user_id: user.id, roles: ["13"] }], channels: [channel, { ...channel, id: "56" }] }],
  });
}
function deny(permission: bigint) {
  emit("CHANNEL_UPDATE", { id: channel.id, permission_overwrites: [{ id: user.id, type: 1, allow: "0", deny: String(permission) }] });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  ready();
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); vi.resetAllMocks(); });

test("Manage Channels can list and revoke its own channel without Manage Server or Create Invite", async () => {
  ready(manage);
  const panel = channelInviteSession(guildId, channel.id, active);
  service.request.mockResolvedValueOnce({ status: 200, body: [link] }).mockResolvedValueOnce({ status: 204 });
  const [row] = await panel.list();
  await expect(fetchGuildInvites(guildId)).rejects.toThrow();
  await expect(panel.create(options)).rejects.toThrow();
  await expect(panel.revoke({ ...row })).rejects.toThrow();
  await panel.revoke(row);
  await expect(panel.revoke(row)).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(service.request.mock.calls).toEqual([["GET", path, null, undefined], ["DELETE", "/invites/sample", null, undefined]]);
});

test("malformed or foreign channel rows never authorize a global code deletion", async () => {
  const panel = channelInviteSession(guildId, channel.id, active);
  for (const bad of [{ ...link, channel: { ...channel, id: "56" } }, { ...link, guild_id: "51" }, { ...link, code: "../sample" }]) {
    service.request.mockResolvedValueOnce({ status: 200, body: [link, bad] });
    await expect(panel.list()).rejects.toThrow();
    await expect(panel.revoke(bad)).rejects.toThrow();
    await expect(panel.revoke(link)).rejects.toThrow();
  }
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("the settings link remains isolated and an explicit deadline or final use beats a longer lifetime", async () => {
  const panel = channelInviteSession(guildId, channel.id, active);
  const short = { ...link, expires_at: new Date(now + 1000).toISOString() };
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: short });
  const created = await panel.create(options);
  expect(service.requestWithOptions).toHaveBeenCalledExactlyOnceWith("POST", path, null, { ...options, flags: 0 },
    expect.objectContaining({ context: { location: "Settings Invite" } }));
  vi.setSystemTime(now + 1000);
  await expect(panel.revoke(created)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: [short, { ...link, uses: 5 }, { ...link, revoked: true }] });
  expect(await panel.list()).toEqual([]);
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { ...link, channel: { id: "56" } } });
  await expect(panel.create(options)).rejects.toThrow();
});

test("a server denial clears revoke authority until the next successful channel list", async () => {
  const panel = channelInviteSession(guildId, channel.id, active);
  service.request.mockResolvedValueOnce({ status: 200, body: [link] }).mockResolvedValueOnce({ status: 403, body: { message: "private-link" } });
  const [row] = await panel.list();
  await expect(panel.list()).rejects.toMatchObject({ status: 403, message: "HTTP 403" });
  await expect(panel.revoke(row)).rejects.toMatchObject(abort);
  await expect(panel.create(options)).rejects.toMatchObject(abort);
  expect(service.request).toHaveBeenCalledTimes(2);
  service.request.mockResolvedValueOnce({ status: 200, body: [] });
  await panel.list();
  await expect(panel.revoke(row)).rejects.toThrow();
});

test("closing, replacing the same login and losing view access discard pending replies", async () => {
  for (const event of ["close", "ready", "deny"]) {
    ready();
    let mounted = true;
    const panel = channelInviteSession(guildId, channel.id, () => mounted);
    service.request.mockResolvedValueOnce({ status: 200, body: [link] });
    const pending = panel.list();
    if (event === "close") mounted = false;
    else if (event === "ready") ready();
    else deny(P.VIEW_CHANNEL);
    await expect(pending).rejects.toMatchObject(abort);
    await expect(panel.create(options)).rejects.toMatchObject(abort);
  }
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("revoke and generation both recheck the specific grant after an MFA prompt", async () => {
  const panel = channelInviteSession(guildId, channel.id, active);
  service.requestWithOptions.mockResolvedValueOnce(challenge);
  prompt.mockImplementationOnce((_challenge, verify) => { deny(P.CREATE_INSTANT_INVITE); return verify(proof); });
  await expect(panel.create(options)).rejects.toThrow();
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
  service.request.mockResolvedValueOnce({ status: 200, body: [link] }).mockResolvedValueOnce(challenge);
  const [row] = await panel.list();
  prompt.mockImplementationOnce((_challenge, verify) => { deny(P.MANAGE_CHANNELS); return verify(proof); });
  await expect(panel.revoke(row)).rejects.toMatchObject(abort);
  expect(prompt).toHaveBeenCalledTimes(2);
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
});

test("role grants exclude everyone, managed, linked and equal roles, and cannot accompany temporary membership", async () => {
  ready(create | P.MANAGE_ROLES);
  const panel = channelInviteSession(guildId, channel.id, active);
  const normal = { ...options, temporary: false };
  for (const role_ids of [[guildId], ["13"], ["15"], ["16"], ["99"], ["14", "14"]]) {
    await expect(panel.create({ ...normal, role_ids })).rejects.toThrow();
  }
  await expect(panel.create({ ...options, role_ids: ["14"] })).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  service.requestWithOptions.mockResolvedValueOnce(challenge);
  prompt.mockImplementationOnce((_challenge, verify) => {
    emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: "14" });
    return verify(proof);
  });
  await expect(panel.create({ ...normal, role_ids: ["14"] })).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
});

test("manual approval and guest voice restrictions cannot be bypassed with stale option state", async () => {
  const normal = { ...options, temporary: false };
  ready(create, ["MEMBER_VERIFICATION_MANUAL_APPROVAL", "MEMBER_VERIFICATION_GATE_ENABLED"]);
  const manual = channelInviteSession(guildId, channel.id, active);
  await expect(manual.create(options)).rejects.toThrow();
  await expect(manual.create({ ...normal, flags: 8 })).rejects.toThrow();
  ready();
  emit("CHANNEL_UPDATE", { ...channel, type: ChannelType.GUILD_VOICE });
  const voice = channelInviteSession(guildId, channel.id, active);
  await expect(voice.create(options)).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { ...link, temporary: false, flags: 1 } });
  expect((await voice.create({ ...normal, flags: 1 })).flags).toBe(1);
  emit("CHANNEL_UPDATE", { id: channel.id, permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: String(P.CONNECT) }] });
  await expect(voice.create({ ...normal, flags: 1 })).rejects.toThrow();
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
});
