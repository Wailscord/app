import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { adminServerId, adminServerInvitation, serverInsights } from "./serverInsights";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const id = "716803198156800000", path = `/guilds/${id}`;
const mounted = () => true;
const ok = (body: unknown) => ({ status: 200, body });
function ready(member_count: number | undefined, permissions = P.VIEW_GUILD_ANALYTICS, features = ["COMMUNITY"]) {
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "account", guilds: [{
    id, owner_id: U.nova.id, name: "Garden", icon: null, channels: [], emojis: [], features, member_count,
    roles: [{ id, name: "@everyone", permissions: String(P.VIEW_CHANNEL | permissions), position: 0 }],
    members: [{ user_id: ME.id, roles: [] }],
  }] });
}

beforeEach(() => { service.request.mockReset(); });
afterEach(() => { useStreamerMode.setState({ enabled: false }); emit("LOGOUT", {}); });

test("weekly comparisons use a shared date range and skip incomplete retention cohorts", async () => {
  ready(500);
  const monday = new Date(2025, 0, 6, 12);
  const start = new Date(monday.getTime() - 44 * 86_400_000);
  service.request.mockResolvedValueOnce(ok([{ visitors: 15, communicators: 0 }, { visitors: 20, communicators: 3 }]))
    .mockResolvedValueOnce(ok([{ new_members: 5 }, { new_members: 0 }]))
    .mockResolvedValueOnce(ok([{}, { pct_retained: 25 }, { pct_retained: 20 }, { pct_retained: 10 }]));
  expect(await serverInsights(id, mounted, monday)).toEqual({ stats: {
    visitors: { value: 15, change: -25 }, communicators: { value: 0, change: -100 },
    new_members: { value: 5 }, pct_retained: { value: 25, change: 25 },
  } });
  expect(service.request.mock.calls).toEqual(["engagement/overview", "growth-activation/overview", "growth-activation/retention"].map((report) =>
    ["GET", `${path}/analytics/${report}`, { start: [start.toISOString()], end: [monday.toISOString()], interval: ["2"] }, undefined]));
});

test("small guilds require verification or partnership and a known member count", async () => {
  ready(499);
  await expect(serverInsights(id, mounted)).resolves.toEqual({ notice: "limited" });
  ready(undefined, P.VIEW_GUILD_ANALYTICS, ["COMMUNITY", "PARTNERED"]);
  await expect(serverInsights(id, mounted)).resolves.toEqual({ notice: "limited" });
  expect(service.request).not.toHaveBeenCalled();
  ready(45, P.VIEW_GUILD_ANALYTICS, ["COMMUNITY", "VERIFIED"]);
  service.request.mockResolvedValueOnce(ok([{ visitors: 2 }])).mockResolvedValueOnce({ status: 502, body: {} }).mockResolvedValueOnce(ok([]));
  await expect(serverInsights(id, mounted)).resolves.toEqual({ notice: "failure", stats: { visitors: { value: 2 } } });
  service.request.mockResolvedValueOnce(ok([{ visitors: 1 }])).mockResolvedValueOnce({ status: 400, body: { code: 30029 } }).mockResolvedValueOnce(ok([]));
  await expect(serverInsights(id, mounted)).resolves.toEqual({ notice: "limited" });
});

test("management alone cannot read metrics; streamer mode and revocation suppress outstanding results", async () => {
  ready(1100, P.MANAGE_GUILD);
  await expect(serverInsights(id, mounted)).rejects.toThrow();
  ready(1100);
  useStreamerMode.setState({ enabled: true, hidePersonalInformation: false });
  await expect(serverInsights(id, mounted)).rejects.toThrow();
  useStreamerMode.setState({ enabled: false });
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValue(ok([{ visitors: 21 }]));
  const pending = serverInsights(id, mounted);
  emit("GUILD_UPDATE", { id, features: [] });
  await expect(pending).rejects.toThrow();
});

test("admin server invitation requires a positive eligibility response and rechecks on explicit acceptance", async () => {
  ready(999, P.MANAGE_GUILD);
  await expect(adminServerInvitation(id, mounted)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  ready(1000, P.MANAGE_GUILD);
  service.request.mockResolvedValueOnce(ok({ eligible_for_admin_server: false })).mockResolvedValue(ok({ eligible_for_admin_server: true }));
  expect(await adminServerInvitation(id, mounted)).toBeUndefined();
  const invite = await adminServerInvitation(id, mounted);
  expect(invite).toBeTypeOf("function");
  emit("GUILD_UPDATE", { id, features: [] });
  await expect(invite?.()).rejects.toThrow();
  expect(service.request.mock.calls.map((call) => call[0])).toEqual(["GET", "GET"]);
  ready(1000, P.MANAGE_GUILD);
  const accepted = await adminServerInvitation(id, mounted);
  service.request.mockResolvedValueOnce(ok({ id: adminServerId }));
  expect(await accepted?.()).toBe(adminServerId);
  expect(service.request).toHaveBeenLastCalledWith("POST", `${path}/join-admin-server`, null, undefined);
});
