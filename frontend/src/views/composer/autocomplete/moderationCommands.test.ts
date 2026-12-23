import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores";
import type { CommandOptionValue } from "@/stores/actions/composer";
import { Permissions as P } from "@/utils/permissions";
import { canModerate, moderate, moderationOptions, type ModerationName } from "./moderationCommands";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request: api, requestWithOptions: api },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const room = { id: "201", guild_id: "200", type: ChannelType.GUILD_TEXT };
const me = { id: "100000000000000001", username: "me" };
const target = { id: "100000000000000002", username: "member", discriminator: "1234" };
const owner = { id: "100000000000000003", username: "owner" };
const user = (value = target.id) => ({ name: "user", type: 6, value });
const duration = (value: number) => ({ name: "duration", type: 4, value });
const history = (value: number) => ({ name: "delete_messages", type: 4, value });
const reason = { type: 3, name: "reason", value: "Spam & abuse" };
const permissions = P.KICK_MEMBERS | P.BAN_MEMBERS | P.MODERATE_MEMBERS;

function ready(granted = permissions, roles: string[] = [], ownerId = owner.id) {
  api.mockResolvedValue({ status: 204 });
  emit("READY", { user: me, users: [target, owner], private_channels: [], guilds: [{
    id: room.guild_id, owner_id: ownerId, channels: [room], roles: [
      { id: room.guild_id, position: 0, permissions: String(P.VIEW_CHANNEL) },
      { id: "300", position: 2, permissions: String(granted) },
      { id: "301", position: 1, permissions: String(P.ADMINISTRATOR) },
      { id: "302", position: 3, permissions: "0" },
    ], members: [{ user: me, roles: ["300"] }, { user: target, roles }, { user: owner, roles: [] }],
  }] });
}

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  api.mockReset();
});

test("visibility uses guild rights and execution rechecks revoked roles, outage and deleted channels", async () => {
  ready(P.KICK_MEMBERS);
  expect(canModerate(room, "kick")).toBe(true);
  expect(canModerate(room, "ban")).toBe(false);
  expect(canModerate(room, "timeout")).toBe(false);
  expect(canModerate({ id: "400", type: ChannelType.DM }, "kick")).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: room.guild_id, user: me, roles: [] });
  await expect(moderate(room, "kick", [user()])).rejects.toThrow(t("6RIwPI"));
  ready();
  emit("GUILD_DELETE", { id: room.guild_id, unavailable: true });
  await expect(moderate(room, "ban", [user(), history(0)])).rejects.toThrow(t("R27LJl"));
  ready();
  emit("CHANNEL_DELETE", room);
  await expect(moderate(room, "timeout", [user(), duration(60)])).rejects.toThrow(t("F5pqSf"));
  expect(api).not.toHaveBeenCalled();
});

test("hierarchy protects self, owner, equal, higher and unresolved roles, and timeout protects administrators", async () => {
  ready();
  for (const id of [owner.id, me.id, "100000000000000009"]) {
    await expect(moderate(room, "ban", [user(id), history(0)])).rejects.toThrow(t("R27LJl"));
  }
  for (const role of ["300", "302", "999"]) {
    emit("GUILD_MEMBER_UPDATE", { guild_id: room.guild_id, user: target, roles: [role] });
    await expect(moderate(room, "kick", [user()])).rejects.toThrow(t("6RIwPI"));
  }
  ready(permissions, ["301"], me.id);
  await expect(moderate(room, "timeout", [user(), duration(60)])).rejects.toThrow(t("F5pqSf"));
  expect(api).not.toHaveBeenCalled();
});

test("rejects malformed, ambiguous or non-choice arguments before any request", async () => {
  ready();
  const invalid: [ModerationName, CommandOptionValue[]][] = [
    ["ban", [user()]], ["ban", [user(), history(60)]], ["ban", [user(), history(0), history(3600)]],
    ["kick", [user(), user()]], ["kick", [user("../@me")]], ["kick", [{ ...user(), type: 3 }]],
    ["kick", [user(), { ...reason, value: true }]], ["kick", [user(), { ...reason, value: "x".repeat(513) }]],
    ["timeout", [user(), duration(0)]], ["timeout", [user(), { ...duration(60), value: "60" }]],
    ["timeout", [user(), history(3600)]], ["timeout", [{ type: 1, name: "user", options: [user()] }, duration(60)]],
  ];
  for (const [name, options] of invalid) await expect(moderate(room, name, options)).rejects.toThrow();
  expect(api).not.toHaveBeenCalled();
});

test("bans preserve zero, use seconds and support owner bans by uncached ID", async () => {
  ready(0n, [], me.id);
  const id = "100000000000000009";
  const choices = moderationOptions("ban").find((o) => o.name === "delete_messages")?.choices;
  expect(choices?.map((c) => c.value)).toEqual([0, 3600, 21600, 43200, 86400, 259200, 604800]);
  await expect(moderate(room, "ban", [user(id), history(0), reason])).resolves.toBe(t("YflWdM", { user: id }));
  expect(api).toHaveBeenCalledWith("PUT", `/guilds/200/bans/${id}`, null, { delete_message_seconds: 0 }, { auditLogReason: reason.value });
});

test("timeout submits an absolute expiry with the audit reason, and rejects API errors locally", async () => {
  ready();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-01-02T03:04:05.000Z"));
  await expect(moderate(room, "timeout", [user(), duration(300), reason])).resolves.toBe(t("BbRV6o", { user: "member#1234", duration: 300 }));
  expect(api).toHaveBeenCalledWith("PATCH", `/guilds/200/members/${target.id}`, null,
    { communication_disabled_until: "2030-01-02T03:09:05.000Z" }, { auditLogReason: reason.value });
  api.mockResolvedValueOnce({ status: 403, body: { message: "Internal detail" } });
  await expect(moderate(room, "kick", [user()])).rejects.toThrow(t("l0gNlp"));
});

test("offline kick removes a member with an audit reason but never creates a ban", async () => {
  const guild = request("POST", "/guilds", null, { name: "Kicks" }).body as Guild;
  try {
    const fixture = GUILDS.find((g) => g.id === guild.id);
    expect.assert(fixture);
    const channel = fixture.channels[0];
    fixture.members.push({ user_id: U.ada.id, roles: [], joined_at: null });
    fixture.memberCount++;
    emit("READY", { user: ME, users: [U.ada], guilds: [{ ...guild, channels: fixture.channels, members: fixture.members }], private_channels: [] });
    api.mockImplementation(request);
    await moderate({ ...channel, guild_id: guild.id }, "kick", [user(U.ada.id), reason]);
    expect(fixture.members.some((m) => m.user_id === U.ada.id)).toBe(false);
    expect(request("GET", `/guilds/${guild.id}/bans`, null, null).body).toEqual([]);
    expect(request("GET", `/guilds/${guild.id}/audit-logs`, null, null).body).toMatchObject({
      audit_log_entries: [{ action_type: 20, target_id: U.ada.id, reason: reason.value }],
    });
  } finally {
    request("DELETE", `/guilds/${guild.id}`, null, null);
  }
});
