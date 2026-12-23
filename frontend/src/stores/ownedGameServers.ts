import { snowflake } from "@/utils/snowflake";
import { DiscordAPIError, requestInSession } from "./actions/messages";
import { privatePanelSession, type PrivatePanelSession } from "./actions/privatePanelSession";
import { defineStore, type Versioned } from "./core";
import { on } from "./dispatcher";
import { useExperimentStore } from "./experiments";
import { hostingEnabled } from "./gameServerAccess";
import { useLurkingStore } from "./lurking";
import { useUserStore } from "./user";

export interface OwnedGameServer {
  id: string;
  name: string;
  game_id: string;
  sku_id: string;
  region_id: string;
  region_name?: string | null;
  plan_name?: string | null;
  subscription_id?: string | null;
  entitlement_id?: string | null;
  ip?: string | null;
  port?: string | null;
  provider_url?: string | null;
  players_count?: number | null;
  max_players_count?: number | null;
  provider_type?: string | null;
  status: string;
}

interface Inventory extends Versioned {
  servers: readonly OwnedGameServer[];
  maxServers: number;
  status: "idle" | "loading" | "ready" | "error";
}
type WireServer = OwnedGameServer & { guild_id?: string; user_id?: string; owner_id?: string };
interface ServerEvent { guild_id?: string; game_server?: WireServer; game_server_id?: string }
interface Snapshot { game_servers: WireServer[]; max_game_servers: number }
interface InventoryChange { id: string; server?: OwnedGameServer }

const path = "/users/@me/game-servers";
const initial = (): Inventory => ({ v: 0, servers: [], maxServers: 5, status: "idle" });
export const useOwnedGameServers = defineStore(initial);
const state = useOwnedGameServers.getState;
let session: PrivatePanelSession | undefined;
let pending: Promise<void> | undefined;
let changes: InventoryChange[] | undefined;
const writes = new Map<string, OwnedGameServer>();

function publish(update: Partial<Inventory>) {
  useOwnedGameServers.setState(({ v }) => ({ ...update, v: v + 1 }));
}
function authorized() {
  const user = useUserStore.getState(), gateway = useLurkingStore.getState();
  return !!user.currentUserId && !!user.authSession && gateway.connected && !!gateway.sessionId && hostingEnabled();
}
function stale() { return new DOMException("Game server access changed", "AbortError"); }
function ownerSession() {
  if (!authorized()) throw stale();
  if (!session) {
    const panel: PrivatePanelSession = privatePanelSession(() => panel === session && authorized());
    session = panel;
  }
  session.assertCurrent();
  return session;
}
function reset() {
  if (!session && !state().servers.length) return;
  if (changes) changes.length = 0;
  session = pending = changes = undefined;
  writes.clear();
  if (state().status !== "idle" || state().servers.length) publish(initial());
}
useUserStore.subscribe((next, prev) => {
  if (next.authSession !== prev.authSession || next.currentUserId !== prev.currentUserId) reset();
});
useLurkingStore.subscribe((next, prev) => {
  if (next.generation !== prev.generation || next.sessionId !== prev.sessionId || !next.connected) reset();
});
useExperimentStore.subscribe(() => { if (!authorized()) reset(); });

export function currentOwnedGameServer(server: OwnedGameServer): boolean {
  return authorized() && state().status === "ready" && state().servers.includes(server) && server.status !== "deleted";
}

function count(value: number) { return Number.isSafeInteger(value) && value >= 0; }
function valid(row: WireServer) {
  const account = useUserStore.getState().currentUserId;
  return snowflake(row?.id) && row.guild_id == null && (row.user_id == null || row.user_id === account) &&
    (row.owner_id == null || row.owner_id === account) && snowflake(row.game_id) && snowflake(row.sku_id) &&
    typeof row.region_id === "string" && !!row.region_id && typeof row.name === "string" && typeof row.status === "string" && !!row.status &&
    (row.subscription_id == null || snowflake(row.subscription_id)) && (row.entitlement_id == null || snowflake(row.entitlement_id)) &&
    (row.players_count == null || count(row.players_count)) && (row.max_players_count == null || count(row.max_players_count)) &&
    [row.region_name, row.plan_name, row.ip, row.port, row.provider_type, row.provider_url].every((v) => v == null || typeof v === "string");
}

function serverRecord(row: OwnedGameServer, previous?: OwnedGameServer): OwnedGameServer {
  const { id, name, game_id, sku_id, region_id, region_name, plan_name, subscription_id, entitlement_id,
    ip, port, provider_url, players_count, max_players_count, provider_type, status } = row;
  return Object.freeze({ id, name, game_id, sku_id, region_id, region_name, plan_name, entitlement_id,
    subscription_id: subscription_id ?? previous?.subscription_id ?? subscription_id,
    ip, port, provider_url, players_count, max_players_count, provider_type, status });
}
function sameTarget(a: OwnedGameServer, b: OwnedGameServer) {
  return a.id === b.id && a.game_id === b.game_id && a.sku_id === b.sku_id && a.region_id === b.region_id &&
    (a.subscription_id ?? null) === (b.subscription_id ?? null) &&
    (a.entitlement_id == null || b.entitlement_id == null || a.entitlement_id === b.entitlement_id);
}
function change(id: string, server?: OwnedGameServer) {
  changes?.push({ id, server });
  const writing = writes.get(id);
  if (writing && (!server || server.status === "deleted" || !sameTarget(writing, server))) writes.delete(id);
  const { servers } = state();
  const index = servers.findIndex((s) => s.id === id);
  if (index < 0 && !server) return;
  const next = server ? (index < 0 ? [...servers, server] : servers.with(index, server)) : servers.toSpliced(index, 1);
  publish({ servers: Object.freeze(next) });
}

on<ServerEvent>(["GAME_SERVER_CREATE", "GAME_SERVER_UPDATE"], ({ guild_id, game_server: row, game_server_id }) => {
  if (guild_id != null || !authorized() || !row || !valid(row) || game_server_id != null && game_server_id !== row.id) return;
  change(row.id, serverRecord(row, state().servers.find((s) => s.id === row.id)));
});
on<ServerEvent>("GAME_SERVER_DELETE", ({ guild_id, game_server_id: id }) => {
  if (guild_id == null && authorized() && snowflake(id)) change(id);
});

function inventoryRows(body: Snapshot, previous?: readonly OwnedGameServer[]) {
  if (!Array.isArray(body?.game_servers) || !count(body.max_game_servers)) throw new Error("Invalid game server inventory");
  const rows = new Map<string, OwnedGameServer>();
  for (const row of body.game_servers) {
    if (!valid(row) || rows.has(row.id)) throw new Error("Invalid owned game server");
    rows.set(row.id, serverRecord(row, previous?.find((s) => s.id === row.id)));
  }
  return rows;
}

export async function billingGameServers(panel: PrivatePanelSession): Promise<OwnedGameServer[]> {
  const body = await panel.request<Snapshot>("GET", path);
  panel.assertCurrent();
  const rows = inventoryRows(body), seen = new Set<string>();
  const servers = [];
  for (const server of rows.values()) {
    if (server.status === "deleted" || !server.subscription_id) continue;
    if (seen.has(server.subscription_id)) throw new Error("Duplicate game server subscription");
    seen.add(server.subscription_id);
    servers.push(server);
  }
  return servers.reverse();
}

async function readInventory(panel: PrivatePanelSession) {
  const journal: InventoryChange[] = [];
  changes = journal;
  try {
    const body = await panel.request<Snapshot>("GET", path);
    panel.assertCurrent();
    const { servers } = state();
    const rows = inventoryRows(body, servers);
    for (const { id, server } of journal) {
      if (!server) rows.delete(id);
      else rows.set(id, server.subscription_id == null && rows.get(id)?.subscription_id ? serverRecord(server, rows.get(id)) : server);
    }
    for (const [id, writing] of writes) {
      const row = rows.get(id);
      if (!row || row.status === "deleted" || !sameTarget(writing, row)) writes.delete(id);
      else if (servers.includes(writing) && (Object.keys(writing) as (keyof OwnedGameServer)[]).every((key) => writing[key] === row[key])) {
        rows.set(id, writing);
      }
    }
    publish({ status: "ready", servers: Object.freeze([...rows.values()]), maxServers: body.max_game_servers });
  } catch (error) {
    panel.assertCurrent();
    publish({ status: "error" });
    throw error;
  } finally {
    if (session === panel) pending = changes = undefined;
  }
}

export async function refreshOwnedGameServers(): Promise<void> {
  const panel = ownerSession();
  if (pending) return pending;
  const request = readInventory(panel);
  if (panel === session) {
    pending = request;
    publish({ status: "loading" });
  }
  return request;
}

async function updateServer(server: OwnedGameServer, name?: string) {
  const panel = ownerSession();
  if (!currentOwnedGameServer(server) || writes.has(server.id)) throw stale();
  const wake = name === undefined;
  const method = wake ? "POST" : "PATCH", url = `${path}/${server.id}${wake ? "/wake" : ""}`;
  const body = wake ? undefined : { name };
  writes.set(server.id, server);
  try {
    const response = await requestInSession<WireServer>(method, url, body, undefined, undefined, undefined, () => {
      panel.assertCurrent();
      if (!currentOwnedGameServer(server)) throw stale();
    });
    panel.assertCurrent();
    const latest = state().servers.find((s) => s.id === server.id);
    if (writes.get(server.id) !== server || !latest || !sameTarget(server, latest) || state().status === "error") throw stale();
    let next: OwnedGameServer;
    if (!wake && response.status === 204) next = Object.freeze({ ...server, name });
    else {
      if (response.status !== 200 || !valid(response.body)) throw new Error("Invalid game server response");
      next = serverRecord(response.body, server);
      if (!sameTarget(server, next)) throw stale();
      if (wake && next.status === "sleeping") next = Object.freeze({ ...next, status: "starting" });
    }
    if (latest === server) change(server.id, next);
    else next = latest;
    if (wake ? next.status !== "starting" && next.status !== "online" : next.status === "deleted" || next.name !== name) {
      throw new Error("Unconfirmed game server update");
    }
  } catch (error) {
    panel.assertCurrent();
    if (error instanceof DOMException && error.name === "AbortError") throw stale();
    if (error instanceof DiscordAPIError) throw new DiscordAPIError(error.status, { code: error.code });
    throw new Error("Game server update failed");
  } finally {
    if (writes.get(server.id) === server) writes.delete(server.id);
  }
}

export async function wakeGameServer(server: OwnedGameServer): Promise<void> {
  if (server.status !== "sleeping") throw new Error("Game server is not sleeping");
  return updateServer(server);
}

export async function renameGameServer(server: OwnedGameServer, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!snowflake(server.subscription_id) || !["online", "offline", "sleeping"].includes(server.status) ||
    !trimmed || trimmed.length > 32 || /[/\\]/.test(trimmed) || trimmed === server.name) {
    throw new Error("Invalid game server rename");
  }
  return updateServer(server, trimmed);
}
