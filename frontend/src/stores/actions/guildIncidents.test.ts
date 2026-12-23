import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GuildIncidents } from "@/discord/types";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { useRolePreviewStore } from "../rolePreview";
import "../index";
import { canManageIncident, canWriteIncident, getIncident, reviewSecurityActions } from "./guildIncidents";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url,
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() } }));

const id = "100";
const hour = 3_600_000;
const now = Date.UTC(2026, 8, 24);
const stamp = (offset: number) => new Date(now + offset).toISOString();
const detection = { raid_detected_at: stamp(-hour) };
function ready(bits = P.MANAGE_GUILD, incidents: GuildIncidents | null = detection) {
  emit("READY", { user: ME, auth_session_id_hash: "review", session_id: "review", guilds: [{
    id, properties: { name: "Community", owner_id: U.nova.id, features: ["COMMUNITY"], incidents_data: incidents },
    roles: [{ id, permissions: "0" }, { id: "101", permissions: String(bits) }],
    members: [{ user_id: ME.id, roles: ["101"] }],
  }] });
}
function state() {
  const guild = getGuild(id);
  if (!guild) throw new Error("Missing test guild");
  return getIncident(guild);
}
function review() { return reviewSecurityActions(id, () => true); }

beforeEach(() => {
  service.request.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  ready();
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test("detected joins and spam expire independently at two hours, even during a longer DM pause", () => {
  ready(P.MANAGE_GUILD, { ...detection, dm_spam_detected_at: stamp(-hour / 2), invites_disabled_until: stamp(1),
    dms_disabled_until: stamp(4 * hour), lockdown_duration_hours: 4 });
  emit("GUILD_UPDATE", { id, name: "Renamed" });
  expect(state()).toMatchObject({ raid: now - hour, spam: now - hour / 2, invites: now + 1, dms: now + 4 * hour, hours: 4 });
  vi.setSystemTime(now + hour);
  expect(state()).toMatchObject({ raid: 0, spam: now - hour / 2, invites: 0, dms: now + 4 * hour });
  vi.setSystemTime(now + 4 * hour);
  expect(state()).toMatchObject({ spam: 0, dms: 0, hours: 2 });
  emit("GUILD_UPDATE", { id, incidents_data: { raid_detected_at: "invalid", lockdown_duration_hours: 40, dms_disabled_until: stamp(5 * hour) } });
  expect(state()).toMatchObject({ raid: 0, hours: 2, dms: now + 5 * hour });
  emit("GUILD_UPDATE", { id, incidents_data: null });
  expect(state().dms).toBe(0);
});

test("review grants cannot substitute for Manage Server", async () => {
  for (const grant of [P.MODERATE_MEMBERS, P.KICK_MEMBERS, P.BAN_MEMBERS]) {
    ready(grant);
    expect(canManageIncident(id)).toBe(true);
    await expect(review().save(true, false, 1)).rejects.toMatchObject({ name: "AbortError" });
  }
  ready(P.VIEW_CHANNEL);
  expect(() => review()).toThrow();
  ready(P.ADMINISTRATOR);
  expect(canWriteIncident(id)).toBe(true);
  useRolePreviewStore.getState().byGuild.set(id, { userId: ME.id, roleIds: ["101"] });
  expect(canManageIncident(id)).toBe(false);
  ready();
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user_id: ME.id, roles: ["101"], pending: true });
  expect(canManageIncident(id)).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
});

test.each([1, 2, 4, 6, 12, 24])("a %i hour intervention only changes confirmed deadlines, not the active detection", async (hours) => {
  const until = stamp(hours * hour);
  const receipt = { invites_disabled_until: until, dms_disabled_until: null };
  service.request.mockResolvedValueOnce({ status: 200, body: receipt });
  await review().save(true, false, hours);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PUT", "/guilds/100/incident-actions", null, { ...receipt, lockdown_duration_hours: hours });
  expect(state()).toMatchObject({ raid: now - hour, invites: now + hours * hour, dms: 0, hours });
  const clear = { invites_disabled_until: null, dms_disabled_until: null, lockdown_duration_hours: null };
  service.request.mockResolvedValueOnce({ status: 200, body: clear });
  await review().save(false, false, hours);
  expect(service.request).toHaveBeenLastCalledWith("PUT", "/guilds/100/incident-actions", null, clear);
  expect(state()).toMatchObject({ raid: now - hour, invites: 0, dms: 0 });
});

test("invalid duration, expired review and permanent invite settings never authorize a new pause", async () => {
  for (const h of [0, -1, 3, 25, Infinity]) await expect(review().save(true, true, h)).rejects.toThrow();
  ready(P.MANAGE_GUILD, { invites_disabled_until: stamp(1000) });
  const before = review();
  vi.setSystemTime(now + 1000);
  await expect(before.save(true, true, 1)).rejects.toMatchObject({ name: "AbortError" });
  emit("GUILD_UPDATE", { id, features: ["COMMUNITY", "INVITES_DISABLED"] });
  expect(state().permanent).toBe(true);
  await expect(review().save(true, false, 2)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 200, body: { dms_disabled_until: stamp(hour + 1000), invites_disabled_until: null } });
  await review().save(false, true, 1);
  expect(state()).toMatchObject({ permanent: true, invites: 0, dms: now + hour + 1000 });
});

test.each(["logout", "replacement", "permission", "close", "unavailable"])("discard late HTTP results after %s", async (reason) => {
  let open = true;
  const view = reviewSecurityActions(id, () => open);
  service.request.mockResolvedValueOnce({ status: 200, body: { invites_disabled_until: stamp(hour), dms_disabled_until: stamp(hour) } });
  const pending = view.save(true, true, 1);
  expect(service.request).toHaveBeenCalledTimes(1);
  if (reason === "logout") emit("LOGOUT", {});
  if (reason === "replacement") ready();
  if (reason === "permission") emit("GUILD_MEMBER_UPDATE", { guild_id: id, user_id: ME.id, roles: [] });
  if (reason === "unavailable") emit("GUILD_DELETE", { id, unavailable: true });
  if (reason === "close") open = false;
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getGuild(id)?.incidents_data?.invites_disabled_until).toBeUndefined();
});

test("a concurrent clear wins over a late receipt and duplicate confirmations cannot repeat the write", async () => {
  const view = review();
  service.request.mockResolvedValueOnce({ status: 200, body: { invites_disabled_until: stamp(hour), dms_disabled_until: stamp(hour) } });
  const save = view.save(true, true, 1);
  const repeated = view.save(true, true, 1);
  emit("GUILD_UPDATE", { id, incidents_data: null });
  await expect(repeated).rejects.toThrow();
  await save;
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(getGuild(id)?.incidents_data).toBeNull();
});

test("an incomplete or mismatched receipt leaves the visible server untouched and permits a retry", async () => {
  const view = review();
  for (const body of [null, { invites_disabled_until: stamp(hour) }, { invites_disabled_until: stamp(2 * hour), dms_disabled_until: null }]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(view.save(true, false, 1)).rejects.toThrow();
    expect(state().invites).toBe(0);
  }
  service.request.mockResolvedValueOnce({ status: 200, body: { invites_disabled_until: stamp(hour), dms_disabled_until: null } });
  await view.save(true, false, 1);
  expect(state().invites).toBe(now + hour);
});
