import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { groupLinks, linkKey, type LinkRules } from "@/discord/roleConnections";
import { displayThreshold, linkFields, linkProviders, threshold } from "@/discord/roleLinkFields";
import { Permissions as P } from "@/utils/permissions";
import { emit, getRole } from "../index";
import { reviewRoleLinks } from "./roleLinks";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const guild = "100", roleId = "101", actor = "1", route = `/guilds/${guild}/roles/${roleId}`;
const config = `${route}/connections/configuration`;
const reddit = { connection_type: "reddit" }, ebay = { connection_type: "ebay" };
const app = { connection_type: "application", application_id: "842" };
const game = { connection_type: "application_identity", application_id: "135" };
const age = linkFields("reddit")[0];
const active = () => true;
const response = (body: unknown) => ({ status: 200, body });
let rules: LinkRules, ids: string[], installed: boolean, gate: boolean;
function ready(manage = false, users: string[] = []) {
  const permissions = manage ? P.MANAGE_GUILD | P.MANAGE_ROLES : P.MANAGE_ROLES;
  emit("READY", { user: { id: actor, username: "me" }, session_id: "links", auth_session_id_hash: "account", guilds: [{
    id: guild, name: "Server", channels: [], owner_id: "90", ...(manage && { game_application_ids: [game.application_id] }),
    roles: [{ id: guild, position: 0, permissions: "0", managed: false }, { id: "103", position: 3, managed: false, permissions: String(permissions) },
      { id: roleId, name: "Role", position: 1, permissions: "0", managed: !!rules.length, tags: rules.length ? { guild_connections: null } : {} }],
    members: [{ user_id: actor, roles: ["103"] }, ...users.map((user_id) => ({ user_id, roles: [roleId] }))],
  }] });
}
function open(mounted = active) {
  const role = getRole(guild, roleId);
  assert(role);
  return reviewRoleLinks(guild, role, mounted);
}
beforeEach(() => {
  rules = [];
  ids = [];
  installed = gate = true;
  service.request.mockReset().mockImplementation(async (method: string, url: string, _query: unknown, body: LinkRules) => {
    if (method === "PUT" && url === config) return response(body);
    if (method !== "GET") throw new Error("Unexpected mutation");
    switch (url) {
      case config: return response(rules);
      case `${route}/member-ids`: return response(ids);
      case `/guilds/${guild}/roles/member-counts`: return response({ 101: ids.length });
      case `/guilds/${guild}/config-gates`: return response({ application_identity_linked_roles_enabled: gate });
      case "/applications/public": return response([{ id: game.application_id, name: "Game" }]);
      case `/guilds/${guild}/integrations`: return response(installed ? [{ id: "800", type: "discord",
        application: { id: app.application_id, name: "Maker", bot: { id: "20" }, role_connections_verification_url: "https://example.invalid/verify" },
        role_connections_metadata: [{ type: 7, name: "Active", key: "active" }] },
      { id: "801", type: "discord", application: { id: "843", name: "No verification", bot: { id: "21" } } }] : []);
      default: throw new Error("Unexpected read");
    }
  });
  ready();
});
afterEach(() => emit("LOGOUT", null));
const writes = () => service.request.mock.calls.filter(([method]) => method !== "GET");

test("one-of keeps a provider's constraints together, including different apps and strict counts", async () => {
  const minimum = threshold(reddit, age, 30);
  const negative = linkFields("ebay").find((field) => field.key === "unique_negative_feedback_count");
  assert(negative);
  const maximum = threshold(ebay, negative, 0);
  expect(minimum).toEqual({ connection_type: "reddit", connection_metadata_field: "created_at", operator: 4, value: "29" });
  expect(maximum).toEqual({ connection_type: "ebay", connection_metadata_field: negative.key, operator: 3, value: "1" });
  expect(displayThreshold(4, "29")).toBe(30);
  expect(displayThreshold(3, "1")).toBe(0);
  expect(displayThreshold(1, "42")).toBe(42);
  const any = groupLinks([[reddit, ebay, minimum, maximum]], "any");
  expect(any).toEqual([[reddit, minimum], [ebay, maximum]]);
  expect(groupLinks(any, "all")).toEqual([[reddit, minimum, ebay, maximum]]);
  expect(groupLinks([[app, { ...app, application_id: "789" }]], "any")).toHaveLength(2);
  const form = await open();
  await form.save(any);
  expect(writes()).toEqual([["PUT", config, null, any]]);
  expect(getRole(guild, roleId)?.tags?.guild_connections).toBeNull();
  expect(service.request.mock.calls.some(([, url]) => url.endsWith("/integrations"))).toBe(false);
});

test("populated roles allow editing a condition and clearing all, but not adding a provider", async () => {
  rules = [[reddit]];
  ready(false, ["3"]);
  const form = await open();
  await expect(form.save([[reddit, ebay]])).rejects.toThrow(/has no members/i);
  const changed = [[reddit, threshold(reddit, age, 1)]];
  await form.save(changed);
  expect(writes()).toEqual([["PUT", config, null, changed]]);
  rules = changed;
  await (await open()).save([]);
  expect(writes().at(-1)).toEqual(["PUT", config, null, []]);
  expect(getRole(guild, roleId)?.tags).not.toHaveProperty("guild_connections");
  expect(getRole(guild, roleId)?.managed).toBe(false);
});

test("rechecks roles, live requirements and fresh membership instead of trusting an empty cached count", async () => {
  let form = await open();
  ids = ["2"];
  await expect(form.save([[reddit]])).rejects.toThrow(/has no members/i);
  ids = [];
  rules = [[ebay]];
  await expect(form.save([[reddit]])).rejects.toThrow();
  rules = [];
  form = await open();
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { ...form.role, position: 4 } });
  await expect(form.save([[reddit]])).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test("rejects partial, duplicate, unavailable or excessive requirements and keeps the original unmodified", async () => {
  const form = await open();
  for (const draft of [[[reddit, reddit]], [[{ connection_type: "instagram" }]], [[app]], [[game]],
    [[{ ...reddit, operator: 4, value: "1" }]], [[{ ...ebay, operator: 1, connection_metadata_field: "created_at", value: "0" }]],
    [linkProviders.slice(0, 11).map((connection_type) => ({ connection_type }))]]) await expect(form.save(draft)).rejects.toThrow();
  expect(writes()).toEqual([]);
  expect(form.original).toEqual([]);
});

test("only installed verifiers and eligible claimed games can be added, and revocation invalidates the review", async () => {
  ready(true);
  const form = await open();
  expect([...form.apps.keys()]).toEqual([linkKey(app), linkKey(game)]);
  const field = form.apps.get(linkKey(app))?.fields[0];
  assert(field);
  const check = threshold(app, field, 1);
  expect(check).toMatchObject({ operator: 1, value: "1", application_id: app.application_id, connection_metadata_field: "active" });
  installed = false;
  await expect(form.save([[app, check]])).rejects.toThrow();
  gate = false;
  await expect(form.save([[game]])).rejects.toThrow();
  expect(writes()).toEqual([]);
  installed = gate = true;
  await form.save([[app, check], [game]]);
  expect(writes()).toEqual([["PUT", config, null, [[app, check], [game]]]]);
});

test("closed views, stale sessions and replies with lost conditions do not publish link state", async () => {
  let mounted = true;
  const view = await open(() => mounted);
  mounted = false;
  await expect(view.save([[reddit]])).rejects.toMatchObject({ name: "AbortError" });
  const session = await open();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
  await expect(session.save([[reddit]])).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
  ready();
  const live = await open();
  service.request.mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([[reddit]]));
  await expect(live.save([[reddit, threshold(reddit, age, 3)]])).rejects.toThrow();
  expect(getRole(guild, roleId)?.tags).toEqual({});
});
