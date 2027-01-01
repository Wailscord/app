import { consoleAccounts } from "../console";
import { connectionDetails, type AuthorizationData, type ConnectionData } from "@/discord/connections";
import { dispatch, later } from "../emitter";
import { accounts as accountsFixture, CROWD } from "../fixtures/users";
import { GAME_COMMERCE_FIXTURE } from "../fixtures/gameCommerce";
import { GAME_COMMUNITY_FIXTURE } from "../fixtures/gameCommunities";
import { G } from "../fixtures/guilds";
import { pixelRoleConnection } from "../fixtures/profileApps";
import type { MockState } from "../state";
import { DAY, NOW, sf } from "../util";
import { fail, noContent, notFound, ok, type Req, type Route } from "./core";

interface Connections {
  accounts: ConnectionData[];
  grants: AuthorizationData[];
  revokeGame?: boolean;
  steam?: ConnectionData;
  steamMatched?: boolean;
}

const sessions = new WeakMap<MockState, Connections>();

let passState = Number(new URLSearchParams(globalThis.location?.search).get("gamePass"));
const activation = (redirect: boolean) => ok({ perk: 1, state: passState, entitlement_id: null, redirect: redirect ? { url: "https://play.example.invalid/redeem" } : null });
const partnerPassRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/partner-perks\/1\/activation-status$/, handler: () => passState ? activation(false) : fail(404, 10138, "Unknown partner activation") },
  { method: "POST", pattern: /^\/users\/@me\/partner-perks\/1$/, handler: () => { passState = 2; return activation(true); } },
  { method: "DELETE", pattern: /^\/users\/@me\/partner-perks\/1$/, handler: () => { passState = 6; return noContent(); } },
];

export function mockConnections(s: MockState, params?: URLSearchParams): Connections {
  const existing = sessions.get(s);
  if (existing) return existing;
  if (!accountsFixture.primary) {
    const empty: Connections = { accounts: [], grants: [] };
    sessions.set(s, empty);
    return empty;
  }
  const accounts: (ConnectionData & { two_way_link: boolean; integrations: unknown[] })[] = [
    { type: "github", id: "4242424", name: "wren-dev", verified: true, visibility: 1, friend_sync: false, show_activity: true, metadata_visibility: 1, metadata: { created_at: "2018-04-14T20:28:37" }, two_way_link: false, revoked: false, integrations: [] },
    { type: "spotify", id: "wrenlistens", name: "Wren", verified: true, visibility: 1, friend_sync: true, show_activity: true, metadata_visibility: 0, two_way_link: false, revoked: false, integrations: [] },
    ...consoleAccounts(),
  ];
  const { application } = pixelRoleConnection(accountsFixture.me.username);
  const connections: Connections = {
    accounts,
    grants: [
      { id: sf(NOW - 32 * DAY), application: { id: sf(NOW - 430 * DAY), name: "Lounge Planner", icon: null }, scopes: ["identify", "guilds", "guilds.members.read"] },
      { id: sf(NOW - 135 * DAY), application: { id: application.id, name: application.name, icon: application.bot.avatar, flags_new: "134217728",
        bot: { id: application.id, username: application.name, bot: true }, description: "Build a tiny world with your friends.",
        terms_of_service_url: "https://example.com/terms", privacy_policy_url: "https://example.com/privacy" },
        scopes: ["identify", "connections", "role_connections.write", "sdk.social_layer"], disclosures: [1, 2] },
    ],
  };
  if (params?.get("grantChange") === "revoke-game") connections.revokeGame = true;
  if (params?.has("connectionDetails")) {
    accounts[1].revoked = true;
    accounts.push(
      { ...accounts[0], type: "reddit", id: "lounge-red", name: "wren-lounge", metadata: null, metadata_visibility: 0 },
      { ...accounts[0], type: "roblox", id: "165001", name: "WrenBuilds", verified: false, visibility: 0, metadata_visibility: 0, metadata: null },
    );
  }
  if (params?.has("subscriberServers")) {
    const guild = s.gameCommunities.guilds.get(GAME_COMMUNITY_FIXTURE.guildIds[1]);
    if (!guild) throw new Error("Missing offline subscriber server.");
    accounts.push({ type: "twitch", id: "441010", name: "wren_stream", verified: true, revoked: false, visibility: 0,
      metadata_visibility: 0, friend_sync: false, show_activity: false, two_way_link: false, integrations: [
        { id: "1302105372216967168", type: "twitch", account: { id: "424242", name: "lounge_live" },
          guild: { id: G.lounge.id, name: G.lounge.properties.name, icon: null } },
        { id: "1302105372216967169", type: "twitch", account: { id: "424243", name: "orbit_workshop" },
          guild: { id: guild.id, name: guild.properties.name, icon: null } },
      ] });
  }
  const gameMode = params?.get("gameCommands");
  if (gameMode === "linked" || gameMode === "connected" || gameMode === "launch-fail") {
    connections.grants.push({ id: GAME_COMMERCE_FIXTURE.grantId, application: { id: GAME_COMMERCE_FIXTURE.parentId, name: "Moonvale (offline demo)" }, scopes: ["identify"] });
  }
  if (s.steamFriends && s.steamFriends !== "unlinked" && s.steamFriends !== "inline") {
    connections.steam = { ...steamAccount };
  }
  sessions.set(s, connections);
  return connections;
}

export function visibleConnections(s: MockState) {
  return mockConnections(s).accounts
    .filter((account) => account.type !== "contacts" && account.verified && !account.revoked && account.visibility === 1)
    .map(({ type, id, name, verified, metadata_visibility, metadata }) => ({
      type, id, name, verified, visibility: 1,
      ...(metadata_visibility === 1 && metadata ? { metadata } : {}),
    }));
}

const steamAccount: ConnectionData = {
  type: "steam", id: "offline-steam", name: "Wren (offline)", verified: true, revoked: false,
  visibility: 0, metadata_visibility: 0, show_activity: false, friend_sync: false,
};

function privateConnections(_: Req, s: MockState) {
  const { accounts, steam } = mockConnections(s);
  return ok(steam ? [...accounts, steam] : accounts);
}

const proofs = new Set<string>();

function connectDomain({ params: [name] }: Req, s: MockState) {
  const domain = decodeURIComponent(name);
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(domain)) return fail(400, 50035, "Invalid domain");
  if (!proofs.has(domain)) {
    proofs.add(domain);
    return { status: 400, body: { message: "Unable to validate domain ownership.", code: 50187, proof: `dh=${"0123456789abcdef".repeat(2)}` } };
  }
  mockConnections(s).accounts.push({ type: "domain", id: domain, name: domain, verified: true, revoked: false, visibility: 1,
    metadata_visibility: 1, show_activity: false, friend_sync: false });
  return ok({});
}

function suggestions(_: Req, s: MockState) {
  const { steam, steamMatched } = mockConnections(s);
  if (!steam) return ok([]);
  if (s.steamFriends === "saved-error") return fail(503, 0, "Saved suggestions unavailable.");
  if (!steamMatched && s.steamFriends !== "matches" && s.steamFriends !== "stacked") return ok([]);
  return ok(CROWD.slice(0, 2).flatMap((suggested_user, index) => s.relationships.some((r) => r.id === suggested_user.id) ? [] : [{
    suggested_user, reasons: [{ platform_type: "steam", name: index ? "Quiet Ridge" : "Orbit Walker" }],
  }]));
}

function ignoreSuggestion(r: Req) {
  dispatch("FRIEND_SUGGESTION_DELETE", { suggested_user_id: r.params[0] });
  return noContent();
}

function steamMatches(_: Req, s: MockState) {
  switch (s.steamFriends) {
    case "reconnect":
    case "inline":
    case "unlinked": return ok({ status: "not_connected" });
    case "private": return ok({ status: "private" });
    case "limited": return fail(429, 0, "Too many requests.");
    case "failed": return fail(503, 0, "Steam friend matching is unavailable.");
    case "empty": return ok({ status: "ok", steam_matches: [] });
    case "matches":
    case "stacked":
    case "truncated": {
      const [first, second] = CROWD;
      mockConnections(s).steamMatched = true;
      return ok({
        status: "ok", truncated: s.steamFriends === "truncated",
        steam_matches: [
          { suggested_user_id: first.id, steam_name: "LanternPilot", steam_display_name: "Orbit Walker" },
          { suggested_user_id: second.id, friend_since: "2021-08-14T12:00:00.000Z" },
        ],
      });
    }
    default: return notFound("Connection");
  }
}

function changeConnection(req: Req, s: MockState) {
  const connections = mockConnections(s);
  const { accounts, steam } = connections;
  const [type, id] = req.params.map(decodeURIComponent);
  if (steam && type === "steam" && id === steam.id) {
    if (req.method === "DELETE") {
      delete connections.steam;
      s.steamFriends = "unlinked";
      return noContent();
    }
    if (req.method !== "PATCH") return notFound("Connection");
    for (const [field, value] of Object.entries(req.body)) {
      if (!(field === "visibility" && (value === 1 || value === 0) || field === "friend_sync" && typeof value === "boolean")) {
        return fail(400, 50035, "Invalid connection setting.");
      }
    }
    return ok(Object.assign(steam, req.body));
  }
  const index = accounts.findIndex((account) => account.type === type && account.id === id);
  if (index < 0) return notFound("Connection");
  if (req.method === "DELETE") {
    accounts.splice(index, 1);
    return noContent();
  }
  const account = accounts[index];
  if (req.method === "POST") {
    if (!account.verified || account.revoked) return fail(403, 50013, "Reconnect this account first.");
    if (type === "reddit") account.metadata = { total_karma: "8371", mod: "1", created_at: "2021-08-03T11:00:00" };
    else if (!account.metadata) return fail(400, 50035, "No details available.");
    return noContent();
  }
  const { settings } = connectionDetails(account);
  for (const [field, value] of Object.entries(req.body)) {
    const valid = field === "visibility" || field === "metadata_visibility" ? value === 0 || value === 1 : typeof value === "boolean";
    if (!Object.hasOwn(settings, field) || !valid) return fail(400, 50035, "Invalid connection setting.");
  }
  Object.assign(account, req.body);
  return ok(account);
}

export const connectionRoutes: Route[] = [
  ...partnerPassRoutes,
  { method: "GET", pattern: /^\/users\/@me\/connections$/, handler: privateConnections },
  { method: "GET", pattern: /^\/friend-suggestions$/, handler: suggestions },
  { method: "DELETE", pattern: /^\/friend-suggestions\/(\d+)$/, handler: ignoreSuggestion },
  { method: "POST", pattern: /^\/users\/@me\/connections\/steam\/friend-matches$/, handler: steamMatches },
  { method: "GET", pattern: /^\/connections\/steam\/authorize$/, handler: () => fail(403, 50013, "Steam authorization is unavailable offline.") },
  { method: "POST", pattern: /^\/users\/@me\/connections\/domain\/([^/]+)$/, handler: connectDomain },
  { method: "POST", pattern: /^\/users\/@me\/connections\/([^/]+)\/([^/]+)\/refresh$/, handler: changeConnection },
  { method: "PATCH", pattern: /^\/users\/@me\/connections\/([^/]+)\/([^/]+)$/, handler: changeConnection },
  { method: "DELETE", pattern: /^\/users\/@me\/connections\/([^/]+)\/([^/]+)$/, handler: changeConnection },
  { method: "GET", pattern: /^\/oauth2\/tokens$/, handler: (req, s) => {
    const connections = mockConnections(s);
    const { grants } = connections;
    if (connections.revokeGame && !req.query.application_ids) {
      connections.revokeGame = false;
      const grant = grants.find((row) => row.scopes.includes("sdk.social_layer"));
      const owner = accountsFixture.me.id;
      if (grant) later(3500, () => {
        const index = grants.indexOf(grant);
        if (accountsFixture.me.id !== owner || index < 0) return;
        grants.splice(index, 1);
        dispatch("OAUTH2_TOKEN_DELETE", { id: grant.id, application_id: grant.application.id });
      });
    }
    return ok(grants);
  } },
  { method: "DELETE", pattern: /^\/oauth2\/tokens\/(\d+)$/, handler: (req, s) => {
    const { grants } = mockConnections(s);
    const index = grants.findIndex((grant) => grant.id === req.params[0]);
    if (index < 0) return notFound("Authorization");
    grants.splice(index, 1);
    return noContent();
  } },
];
