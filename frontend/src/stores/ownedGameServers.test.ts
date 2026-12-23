import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "./dispatcher";
import { useExperimentStore } from "./experiments";
import { useLurkingStore } from "./lurking";
import { currentOwnedGameServer, refreshOwnedGameServers, renameGameServer, useOwnedGameServers, wakeGameServer, type OwnedGameServer } from "./ownedGameServers";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const path = "/users/@me/game-servers";
const experiment = murmurhash3("2026-06-game-server-hosting-in-shop");
const state = useOwnedGameServers.getState;
const server = {
  id: "31", name: "Friends", game_id: "8", sku_id: "95", region_id: "us-east", region_name: "US East", plan_name: "Small",
  subscription_id: "51", entitlement_id: "41", provider_type: "shockbyte", status: "sleeping", ip: "192.0.2.1", port: "25565",
  players_count: 0, max_players_count: 10, provider_url: "https://panel.example.invalid/owner",
} satisfies OwnedGameServer;
const other = { ...server, id: "12", subscription_id: "52", entitlement_id: "42", status: "online" };
const ok = (body: unknown) => ({ status: 200, body });
const inventory = (...game_servers: OwnedGameServer[]) => ok({ game_servers, max_game_servers: 3 });
const renamed = { status: 204, body: null };
function ready(bucket = 1, account = "1", flags = 0) {
  emit("READY", { user: { id: account, username: "player" }, session_id: "gateway", auth_session_id_hash: "hash", guilds: [],
    apex_experiments: { assignments: { 1: { [account]: { assignments: [[experiment, bucket, flags]] } } } } });
}
async function load(...rows: OwnedGameServer[]) {
  native.request.mockResolvedValueOnce(inventory(...rows));
  await refreshOwnedGameServers();
  return state().servers;
}
function delay() {
  let finish!: (response: unknown) => void;
  native.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return finish;
}

beforeEach(() => ready());
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only a connected, authenticated owner in either user treatment can fetch or receive private rows", async () => {
  for (const disable of [() => ready(0), () => ready(3), () => ready(1, "1", 8), () => emit("AUTH_SESSION_CHANGE", {}),
    () => emit("CONNECTION_CLOSED", {}), () => useLurkingStore.setState({ sessionId: "" }), () => emit("LOGOUT", null)]) {
    ready();
    disable();
    emit("GAME_SERVER_CREATE", { game_server: server });
    expect(state().servers).toEqual([]);
    await expect(refreshOwnedGameServers()).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(native.request).not.toHaveBeenCalled();
  ready(2);
  expect(await load(server, other)).toEqual([server, other]);
  expect(state()).toMatchObject({ status: "ready", maxServers: 3 });
  expect(native.request.mock.calls).toEqual([["GET", path, null, undefined]]);
});

test("concurrent reads share the GET and replay owner changes, including deletes unseen by the renderer", async () => {
  const finish = delay();
  const first = refreshOwnedGameServers(), second = refreshOwnedGameServers();
  expect(state().status).toBe("loading");
  emit("GAME_SERVER_UPDATE", { game_server: { ...server, status: "online", subscription_id: undefined } });
  emit("GAME_SERVER_DELETE", { game_server_id: other.id });
  const created = { ...other, id: "17" };
  emit("GAME_SERVER_CREATE", { guild_id: null, game_server: created });
  emit("GAME_SERVER_DELETE", { guild_id: "77", game_server_id: created.id });
  emit("GAME_SERVER_UPDATE", { guild_id: "77", game_server: server });
  emit("GAME_SERVER_CREATE", { game_server: { ...other, guild_id: "77" } });
  emit("GAME_SERVER_CREATE", { game_server: { ...other, user_id: "2" } });
  finish(inventory(server, other));
  await Promise.all([first, second]);
  expect(native.request).toHaveBeenCalledTimes(1);
  expect(state().servers).toEqual([{ ...server, status: "online" }, created]);
});

test("updates preserve subscriptions, but a delete and recreate cannot inherit one from a pending snapshot", async () => {
  const [before] = await load(server);
  emit("GAME_SERVER_UPDATE", { game_server: { ...server, name: "Team", subscription_id: null } });
  expect(currentOwnedGameServer(before)).toBe(false);
  expect(state().servers[0]).toMatchObject({ name: "Team", subscription_id: server.subscription_id });
  const [next] = await load({ ...server, subscription_id: undefined });
  expect(next.subscription_id).toBe(server.subscription_id);
  const finish = delay(), refresh = refreshOwnedGameServers();
  expect(currentOwnedGameServer(next)).toBe(false);
  emit("GAME_SERVER_DELETE", { game_server_id: server.id });
  emit("GAME_SERVER_CREATE", { game_server: { ...server, subscription_id: undefined } });
  finish(inventory(server));
  await refresh;
  expect(state().servers[0].subscription_id).toBeUndefined();
  await expect(renameGameServer(state().servers[0], "New")).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(3);
});

test("failed, ambiguous and non-owner reads never advertise a usable inventory and can be retried explicitly", async () => {
  const [reviewed] = await load(server);
  for (const response of [{ status: 503 }, inventory(server, server), inventory({ ...server, id: "1/wake" }),
    ok({ game_servers: [{ ...server, guild_id: "6" }], max_game_servers: 5 }), ok({ game_servers: [], max_game_servers: -1 })]) {
    native.request.mockResolvedValueOnce(response);
    await expect(refreshOwnedGameServers()).rejects.toThrow();
    expect(state().status).toBe("error");
    expect(currentOwnedGameServer(reviewed)).toBe(false);
  }
  native.request.mockResolvedValueOnce(ok({ game_servers: [], max_game_servers: 0 }));
  await refreshOwnedGameServers();
  expect(state()).toMatchObject({ servers: [], status: "ready", maxServers: 0 });
});

test("writes require the exact reviewed row, a sleeping wake target and a changed valid subscription name", async () => {
  const [sleeping, online] = await load(server, other);
  for (const name of ["  ", "  Friends ", "bad/name", "bad\\name", "a".repeat(33)]) {
    await expect(renameGameServer(sleeping, name)).rejects.toThrow();
  }
  await expect(wakeGameServer(online)).rejects.toThrow();
  await expect(wakeGameServer({ ...sleeping })).rejects.toThrow();
  await expect(renameGameServer({ ...sleeping, id: other.id }, "New")).rejects.toThrow();
  emit("GAME_SERVER_UPDATE", { game_server: { ...server, name: "Other name" } });
  await expect(renameGameServer(sleeping, "New")).rejects.toThrow();
  await expect(wakeGameServer(sleeping)).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("wake sends no body and uses the returned server; PATCH sends only the trimmed name", async () => {
  const [sleeping] = await load(server);
  const finish = delay(), waking = wakeGameServer(sleeping);
  await expect(wakeGameServer(sleeping)).rejects.toThrow();
  expect(state().servers[0].status).toBe("sleeping");
  finish(ok({ ...server, subscription_id: undefined, players_count: 1 }));
  await waking;
  const [starting] = state().servers;
  expect(starting).toEqual({ ...server, status: "starting", players_count: 1 });
  await expect(renameGameServer(starting, "New")).rejects.toThrow();
  emit("GAME_SERVER_UPDATE", { game_server: { ...starting, status: "offline" } });
  native.request.mockResolvedValueOnce(renamed);
  const name = "a".repeat(32);
  await renameGameServer(state().servers[0], ` ${name} `);
  expect(state().servers[0]).toEqual({ ...starting, status: "offline", name });
  expect(native.request.mock.calls.slice(1)).toEqual([["POST", `${path}/31/wake`, null, undefined], ["PATCH", `${path}/31`, null, { name }]]);
});

test("a denied rename and a wrong-server wake cannot claim success or echo private addresses", async () => {
  const [owned] = await load(server);
  native.request.mockResolvedValueOnce({ status: 403, body: { code: 50001, message: server.provider_url } })
    .mockResolvedValueOnce(ok(other)).mockRejectedValueOnce(new Error(server.ip));
  await expect(renameGameServer(owned, "New")).rejects.toMatchObject({ status: 403, body: { code: 50001 }, message: "HTTP 403" });
  await expect(wakeGameServer(owned)).rejects.toThrow();
  await expect(wakeGameServer(owned)).rejects.toThrow("Game server update failed");
  expect(state().servers).toEqual([server]);
});

test("a matching gateway acknowledgement wins over a stale wake reply; deletion cancels an outstanding rename", async () => {
  const [sleeping] = await load(server);
  const finishWake = delay(), wake = wakeGameServer(sleeping);
  emit("GAME_SERVER_UPDATE", { game_server: { ...server, status: "online", players_count: 3 } });
  finishWake(ok(server));
  await wake;
  expect(state().servers[0]).toMatchObject({ status: "online", players_count: 3 });
  const finishRename = delay(), rename = renameGameServer(state().servers[0], "New");
  emit("GAME_SERVER_DELETE", { game_server_id: server.id });
  finishRename(renamed);
  await expect(rename).rejects.toMatchObject({ name: "AbortError" });
  expect(state().servers).toEqual([]);
});

test("a snapshot started during a write cannot undo a confirmed rename", async () => {
  const [old] = await load(server);
  const finishRename = delay(), rename = renameGameServer(old, "New");
  const finishRead = delay(), read = refreshOwnedGameServers();
  finishRename(renamed);
  await rename;
  finishRead(inventory(server, other));
  await read;
  expect(state().servers).toEqual([{ ...server, name: "New" }, other]);
});

test("an unchanged early GET keeps a write valid but an intervening removal permanently revokes it", async () => {
  const [old] = await load(server);
  const finishRename = delay(), rename = renameGameServer(old, "New");
  await load(server, other);
  finishRename(renamed);
  await rename;
  expect(state().servers[0].name).toBe("New");

  const finishWake = delay(), wake = wakeGameServer(state().servers[0]);
  await load(other);
  emit("GAME_SERVER_CREATE", { game_server: { ...server, status: "online" } });
  finishWake(ok(server));
  await expect(wake).rejects.toMatchObject({ name: "AbortError" });
  expect(state().servers).toEqual([other, { ...server, status: "online" }]);
});

test("a provider failure replaces stale sleeping details without reporting a successful wake", async () => {
  const [old] = await load(server);
  const failed = { ...server, status: "provider_errored", ip: null, provider_url: null };
  native.request.mockResolvedValueOnce(ok(failed));
  await expect(wakeGameServer(old)).rejects.toThrow();
  expect(state().servers).toEqual([failed]);
  await expect(renameGameServer(state().servers[0], "New")).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(2);
});

test.each(["logout", "account", "ready", "auth", "gateway", "disconnect", "revocation"])("%s retires late reads and writes even when the new login reuses identifiers", async (reason) => {
  const [old] = await load(server);
  const finishWrite = delay(), write = wakeGameServer(old);
  const finishRead = delay(), read = refreshOwnedGameServers();
  switch (reason) {
    case "logout": emit("LOGOUT", null); break;
    case "account": ready(1, "2"); break;
    case "ready": ready(); break;
    case "auth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" }); break;
    case "gateway": useLurkingStore.setState({ sessionId: "new" }); break;
    case "disconnect": emit("CONNECTION_CLOSED", {}); emit("CONNECTION_OPEN", {}); break;
    case "revocation": useExperimentStore.setState({ user: new Map() }); break;
  }
  expect(state()).toMatchObject({ status: "idle", servers: [] });
  expect(currentOwnedGameServer(old)).toBe(false);
  if (reason === "logout" || reason === "disconnect") ready();
  if (reason === "revocation") useExperimentStore.setState({ user: new Map([[experiment, [experiment, 1] as const]]) });
  const finishCurrent = delay(), current = refreshOwnedGameServers();
  finishWrite(ok(server));
  finishRead(inventory(server));
  await expect(write).rejects.toMatchObject({ name: "AbortError" });
  await expect(read).rejects.toMatchObject({ name: "AbortError" });
  expect(state()).toMatchObject({ status: "loading", servers: [] });
  finishCurrent(inventory(other));
  await current;
  expect(state().servers).toEqual([other]);
});

test("a challenge cannot replay a wake after a newer gateway event", async () => {
  const [old] = await load(server);
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementation((_challenge, verify) => {
    emit("GAME_SERVER_UPDATE", { game_server: { ...server, status: "online" } });
    return verify({ ticket: "fixture", mfa_type: "totp", data: "123456" });
  });
  await expect(wakeGameServer(old)).rejects.toMatchObject({ name: "AbortError" });
  expect(state().servers[0].status).toBe("online");
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});
