import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import type { Connection } from "@/views/guilds/onboarding";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { loadConnectionApplications, onboardingConnectionsEnabled, validateConnections } from "./serverOnboardingConnections";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));
const experiment = murmurhash3("2026-12-community-account-link-onboarding");
const id = "50";
const access = Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES | Permissions.VIEW_CHANNEL;
function ready(bucket = 1, permissions = access) {
  emit("READY", {
    user: { id: "9", username: "Tester", discriminator: "0", avatar: null }, session_id: "session", auth_session_id_hash: "hash",
    apex_experiments: { assignments: { 1: { 9: { assignments: [[experiment, 0, 8]] } } } },
    guilds: [{ id, name: "Garden", owner_id: "10", joined_at: "2024-01-01", features: ["COMMUNITY"],
      roles: [{ id, permissions: String(permissions), position: 0 }], members: [{ user_id: "9", roles: [] }], channels: [],
      experiments: { assignments: [[experiment, bucket]] } }],
  });
}
function guild() {
  const guild = getGuild(id);
  if (!guild) throw new Error("Missing test guild");
  return guild;
}
const provider = (provider_id: string): Connection => ({ connection_type: 1, provider_id });
const app = (application_id: string): Connection => ({ connection_type: 0, application_id });
const session = () => privatePanelSession(() => true);
beforeEach(() => ready());
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("an experiment or role permission loss also blocks clearing all requests", () => {
  expect(onboardingConnectionsEnabled(id)).toBe(true);
  expect(onboardingConnectionsEnabled("51")).toBe(false);
  ready(0);
  expect(() => validateConnections(guild(), [])).toThrow();
  ready(1, access & ~Permissions.MANAGE_ROLES);
  expect(() => validateConnections(guild(), [])).toThrow();
});

test("validates identity independent of description and enforces the length and count boundaries", () => {
  const ten = Array.from({ length: 10 }, (_, index) => app(String(index + 1)));
  validateConnections(guild(), ten);
  validateConnections(guild(), [{ ...provider("bluesky"), description: "a".repeat(100) }]);
  for (const invalid of [
    [...ten, provider("github")], [app("18446744073709551616")], [provider("domain")], [provider("twitter_legacy")],
    [provider("constructor")], [provider("twitch"), { ...provider("twitch"), description: "different" }],
    [{ ...provider("xbox"), description: "a".repeat(101) }], [{ ...app("10"), provider_id: "steam" }],
  ]) expect(() => validateConnections(guild(), invalid)).toThrow();
});

test("catalog ignores invalid IDs and mismatched records and cannot authorize a different panel", async () => {
  const panel = session();
  request.mockResolvedValueOnce({ status: 200, body: { application_ids: ["123", "123", "../", "456"] } })
    .mockResolvedValueOnce({ status: 200, body: { id: "123", name: "Garden Tools" } })
    .mockResolvedValueOnce({ status: 200, body: { id: "789", name: "Another game" } });
  await loadConnectionApplications(panel, id, vi.fn());
  expect(request.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ["GET", "/guilds/50/onboarding/allowed-applications"], ["GET", "/applications/123/public"], ["GET", "/applications/456/public"],
  ]);
  const scope = { session: panel, original: [app("12"), provider("samsung")] };
  validateConnections(guild(), [app("123"), provider("samsung"), app("12")], scope);
  for (const row of [app("456"), app("789"), provider("tiktok")]) expect(() => validateConnections(guild(), [row], scope)).toThrow();
  expect(() => validateConnections(guild(), [app("123")], { session: session(), original: [] })).toThrow();
});

test("a failed allowlist read does not suppress valid external providers or authorize unlisted games", async () => {
  const panel = session();
  request.mockResolvedValueOnce({ status: 403, body: {} });
  await loadConnectionApplications(panel, id, vi.fn());
  const scope = { session: panel, original: [] };
  validateConnections(guild(), [provider("twitter"), provider("amazon-music")], scope);
  expect(() => validateConnections(guild(), [app("12")], scope)).toThrow();
});
