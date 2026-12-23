import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Guild } from "@/discord/types";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import "../index";
import { saveSafetySetting, type SafetyChange } from "./guildSafety";
import { activityAlerts, alertsChannel, communityRaidOptOut, memberListFeature, raidOptIn, reportingPilot } from "./guildSafetyPolicy";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const id = "100";
function guild() {
  const current = getGuild(id);
  assert(current);
  return current;
}
const save = (change: SafetyChange, base = guild()) => saveSafetySetting(base, change, () => true);
const update = (patch: Partial<Guild>) => emit("GUILD_UPDATE", { id, ...patch });
const response = (body: Partial<Guild>) => ({ status: 200, body: { id, ...body } });
const permission = P.VIEW_CHANNEL | P.MANAGE_GUILD | P.SEND_MESSAGES;

beforeEach(() => {
  service.request.mockReset();
  emit("READY", { user: ME, session_id: "fixture", auth_session_id_hash: "fixture", guilds: [{
    id, name: "Community", owner_id: U.nova.id, features: ["COMMUNITY", "NEWS"], verification_level: 1, explicit_content_filter: 2,
    roles: [{ id, position: 0, permissions: String(permission) }], members: [{ user_id: ME.id, roles: [] }],
    public_updates_channel_id: "200", channels: [
      { id: "200", type: ChannelType.GUILD_TEXT }, { id: "201", type: ChannelType.GUILD_TEXT },
      { id: "202", type: ChannelType.GUILD_VOICE }, { id: "203", type: ChannelType.GUILD_ANNOUNCEMENT },
    ],
  }] });
});
afterEach(() => { emit("LOGOUT", {}); });

test("community alerts inherit the updates channel and preserve unrelated features", async () => {
  expect(alertsChannel(guild())).toBe("200");
  expect(activityAlerts(guild())).toBe(true);
  const features = ["COMMUNITY", "NEWS", communityRaidOptOut];
  service.request.mockResolvedValueOnce(response({ features }));
  await save({ field: "raidAlerts", value: false });
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", "/guilds/100", null, { features });
  expect(activityAlerts(guild())).toBe(false);
  service.request.mockResolvedValueOnce(response({ safety_alerts_channel_id: "201" }));
  await save({ field: "safety_alerts_channel_id", value: "201" });
  expect(alertsChannel(guild())).toBe("201");
  expect(activityAlerts(guild())).toBe(false);
  service.request.mockResolvedValueOnce(response({ features: ["COMMUNITY", "NEWS"] }));
  await save({ field: "raidAlerts", value: true });
  expect(service.request).toHaveBeenLastCalledWith("PATCH", "/guilds/100", null, { features: ["COMMUNITY", "NEWS"] });
});

test("non-community servers opt in only after configuring a channel and can show Members independently", async () => {
  update({ features: [], public_updates_channel_id: null });
  expect(activityAlerts(guild())).toBe(false);
  await expect(save({ field: "raidAlerts", value: true })).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
  update({ safety_alerts_channel_id: "200" });
  service.request.mockResolvedValueOnce(response({ features: [raidOptIn] }));
  await save({ field: "raidAlerts", value: true });
  expect(activityAlerts(guild())).toBe(true);
  service.request.mockResolvedValueOnce(response({ features: [raidOptIn, memberListFeature] }));
  await save({ field: "memberList", value: true });
  expect(service.request).toHaveBeenLastCalledWith("PATCH", "/guilds/100", null, { features: [raidOptIn, memberListFeature] });
});

test("hidden, read-only, non-text, missing and foreign channels cannot receive alerts", async () => {
  emit("CHANNEL_CREATE", { id: "204", guild_id: "101", type: ChannelType.GUILD_TEXT });
  for (const value of ["202", "203", "204", "205"]) {
    await expect(save({ field: "safety_alerts_channel_id", value })).rejects.toMatchObject({ name: "AbortError" });
  }
  for (const missing of [P.VIEW_CHANNEL, P.SEND_MESSAGES]) {
    emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(permission & ~missing) } });
    await expect(save({ field: "safety_alerts_channel_id", value: "201" })).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(service.request).not.toHaveBeenCalled();
});

test("level changes enforce community minimums and restore zero for standard servers", async () => {
  for (const value of [-1, 0, 1.5, 5, NaN]) await expect(save({ field: "verification_level", value })).rejects.toThrow(/verification/i);
  for (const value of [-1, 0, 0.5, 1, 3, Infinity]) await expect(save({ field: "explicit_content_filter", value })).rejects.toThrow(/filter/i);
  await expect(save({ field: "memberList", value: true })).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce(response({ verification_level: 4 }));
  await save({ field: "verification_level", value: 4 });
  expect(guild().verification_level).toBe(4);
  update({ features: [] });
  for (const field of ["verification_level", "explicit_content_filter"] as const) {
    service.request.mockResolvedValueOnce(response({ [field]: 0 }));
    await save({ field, value: 0 });
    expect(service.request).toHaveBeenLastCalledWith("PATCH", "/guilds/100", null, { [field]: 0 });
    expect(guild()[field]).toBe(0);
  }
});

test("only pilot guilds can change reporting and the nested channel survives the flat patch", async () => {
  const setting = { field: "moderator_reporting_enabled", value: true } as const;
  await expect(save(setting)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
  update({ features: [reportingPilot], moderator_reporting: { moderator_reporting_enabled: false, moderator_report_channel_id: "201" } });
  service.request.mockResolvedValueOnce(response({ moderator_reporting: { moderator_reporting_enabled: true } }));
  await save(setting);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", "/guilds/100", null, { moderator_reporting_enabled: true });
  expect(guild().moderator_reporting).toEqual({ moderator_reporting_enabled: true, moderator_report_channel_id: "201" });
});

test("stale panels, a policy change and loss of management block writes before dispatch", async () => {
  const old = guild();
  update({ verification_level: 3, features: ["COMMUNITY", "VERIFIED"] });
  const level = { field: "verification_level", value: 4 } as const;
  await expect(save(level, old)).rejects.toMatchObject({ name: "AbortError" });
  await expect(save({ field: "raidAlerts", value: false }, old)).rejects.toMatchObject({ name: "AbortError" });
  await expect(saveSafetySetting(guild(), level, () => false)).rejects.toMatchObject({ name: "AbortError" });
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(P.VIEW_CHANNEL) } });
  await expect(save(level)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("wrong-guild, malformed and outdated acknowledgements do not replace the live policy", async () => {
  const level = { field: "verification_level", value: 4 } as const;
  for (const patch of [{ id: "101", verification_level: 4 }, { verification_level: 2 }, {}]) {
    service.request.mockResolvedValueOnce(response(patch));
    await expect(save(level)).rejects.toThrow(/Unexpected/);
    expect(guild().verification_level).toBe(1);
  }
  service.request.mockResolvedValueOnce(response({ verification_level: 4 }));
  const pending = save(level);
  update({ verification_level: 3 });
  await pending;
  expect(guild().verification_level).toBe(3);
});
