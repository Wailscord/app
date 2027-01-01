import type { ApplicationRecord } from "@/discord/games";
import type { ActivityInventoryEntry } from "../native";
import type { GameApplicationState, LocationEdit } from "../types";
import { libraryLocations } from "./games";
import { dispatch } from "./emitter";
import { GAME_COMMERCE_FIXTURE, gameCommerceApplication } from "./fixtures/gameCommerce";
import { cloudPlay, orbitApp } from "./fixtures/channelActivity";
import { libraryMasterSku, libraryRunningGame } from "./rest/activity";
import { organizationInviteMode } from "./fixtures/linkDemos";
import { mockConnections } from "./rest/connections";
import { fail, ok, type Req, type Route } from "./rest/core";
import type { MockState } from "./state";
import { MINUTE, NOW, sf } from "./util";

export const GAME_COMMAND_FIXTURE = {
  ...GAME_COMMERCE_FIXTURE,
  authorizationURL: "https://example.invalid/moonvale/link",
};
const canonical = { id: GAME_COMMAND_FIXTURE.gameId, name: "Moonvale (offline demo)", type: 5 };
const application: ApplicationRecord = {
  ...gameCommerceApplication, parent_id: GAME_COMMAND_FIXTURE.parentId,
  primary_sku_id: GAME_COMMAND_FIXTURE.skuId, embedded_surfaces: [], flags: 1 << 10,
  connection_entrypoint_url: GAME_COMMAND_FIXTURE.authorizationURL,
  linked_games: [{ id: canonical.id, application: canonical }, ...(cloudPlay ? [{ id: orbitApp.id, type: 3 }] : [])],
};
const game: ApplicationRecord = { ...canonical,
  linked_games: [{ id: application.id, type: 2, application }] };

interface GameCommandsFixture {
  state: GameApplicationState;
  authorizations: ("web" | "rpc")[];
  launches: number;
  joined?: boolean;
  failAuthorization: boolean;
  failLaunch: boolean;
}
const sessions = new WeakMap<MockState, GameCommandsFixture>();
export function mockGameApplications(state: MockState): GameCommandsFixture {
  const existing = sessions.get(state);
  if (existing) return existing;
  const mode = new URLSearchParams(globalThis.location?.search).get("gameCommands") ?? "web";
  const web = mode !== "unavailable" && !mode.startsWith("provider");
  const fixture: GameCommandsFixture = {
    state: { applicationId: application.id, connectionApplicationId: application.id,
      connectionEntrypointUrl: web ? application.connection_entrypoint_url ?? undefined : undefined,
      canAuthorizeRPC: mode === "rpc" || mode === "rpc-fail", isConnected: mode === "connected", isLaunchable: mode === "launchable" || mode === "linked" || mode === "launch-fail" || mode === "connected" },
    authorizations: [], launches: 0, failAuthorization: mode === "rpc-fail" || mode === "web-fail", failLaunch: mode === "launch-fail",
  };
  sessions.set(state, fixture);
  return fixture;
}

export function gameApplicationCall(method: string, args: unknown[], state: MockState): unknown {
  if (method === "ActivityInventory") {
    const mode = new URLSearchParams(globalThis.location?.search).get("activityInventory");
    if (mode !== "friends" && mode !== "trending") return [];
    const authors = state.relationships.filter((r) => r.type === (mode === "friends" ? 1 : 3)).slice(0, 5);
    return authors.map(({ user_id }, i): ActivityInventoryEntry => ({
      id: sf(NOW - i * MINUTE), applicationId: "1393381343232001001", authorId: user_id, participants: [user_id], trending: true,
    }));
  }
  if (method === "LaunchableGame") {
    const ids = args[2], { isConnected, isLaunchable } = mockGameApplications(state).state;
    return (isConnected || isLaunchable) && Array.isArray(ids) ? ids.find((id) => id === application.id || id === game.id) ?? null : null;
  }
  if (method === "LibraryLocations") return libraryLocations(state, args[3] as LocationEdit | null);
  if (method === "LibraryLaunchers") {
    const { isConnected, isLaunchable } = mockGameApplications(state).state;
    if (isConnected) return libraryRunningGame(state, game.id) ? { [game.id]: "running" } : {};
    return isLaunchable && libraryMasterSku(state, game.id) ? { [game.id]: "registered" } : {};
  }
  const id = args[2];
  if (id !== application.id && id !== game.id) throw new Error("This application has no offline game-command fixture.");
  const fixture = mockGameApplications(state);
  if (method === "GameApplication") return { ...fixture.state, applicationId: id };
  if (method === "LaunchGame") {
    if (args[4] != null && args[4] !== libraryMasterSku(state, id)) throw new Error("This game is unavailable in your library.");
    if (fixture.state.isConnected) return;
    if (!fixture.state.isLaunchable || fixture.failLaunch) throw new Error("The offline fixture rejected the launch.");
    fixture.launches++;
    return;
  }
  if (method !== "StartGameAuthorization") throw new Error("Unknown offline game command.");
  const flow = args[3];
  if (fixture.failAuthorization) throw new Error("The offline fixture rejected authorization.");
  if (flow === "rpc" && (!fixture.state.canAuthorizeRPC || args[4] !== fixture.state.connectionApplicationId)) throw new Error("No matching authenticated offline RPC subscription.");
  if (flow === "web" && (args[4] !== fixture.state.connectionEntrypointUrl || !fixture.state.connectionEntrypointUrl)) throw new Error("The offline authorization URL changed.");
  if (flow !== "rpc" && flow !== "web") throw new Error("Unknown offline authorization flow.");
  fixture.authorizations.push(flow);
  if (organizationInviteMode != null) setTimeout(() => completeMockGameAuthorization(state), 800);
  return flow;
}

export function completeMockGameAuthorization(state: MockState): void {
  const fixture = mockGameApplications(state);
  if (!fixture.authorizations.length) throw new Error("Start the offline authorization flow first.");
  const grant = { id: GAME_COMMAND_FIXTURE.grantId, application: { id: GAME_COMMAND_FIXTURE.parentId, name: "Moonvale (offline demo)" }, scopes: ["identify"] };
  const connections = mockConnections(state);
  if (!connections.grants.some((existing) => existing.id === grant.id)) connections.grants.push(grant);
  dispatch("OAUTH2_TOKEN_CREATE", grant);
}

export function gameApplicationQuery(request: Req): boolean {
  return request.query.application_ids?.every((id) => id === application.id || id === game.id) === true;
}

export const gameApplicationRoutes: Route[] = [
  { method: "GET", pattern: /^\/applications\/public$/, matches: gameApplicationQuery,
    handler: (request) => {
      const ids = request.query.application_ids;
      if (!ids?.length) return fail(400, 50035, "Application IDs are required.");
      return ok(ids.map((id) => id === application.id ? application : game));
    } },
];
