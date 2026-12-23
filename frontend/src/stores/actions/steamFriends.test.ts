import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RelationshipType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { getUser } from "../user";
import { connectSteam, findSteamFriends, prepareSteamSearch, requestSteamFriend, savedSteamFriends, steamAccounts, steamAvailable,
  steamRequestNote, steamSession, type SteamAccount } from "./steamFriends";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), open: vi.fn() }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.open } }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (s: string) => `proxied:${s}` }));

const url = "https://steamcommunity.com/openid/login?openid.return_to=https%3A%2F%2Fdiscord.com%2Fapi%2Fv9%2Fconnections%2Fsteam%2Fcallback%3Fstate%3Dopaque";
const account: SteamAccount = { id: "76", name: "Wren", verified: true, friend_sync: true, visibility: 1, two_way_link: false };
const raw = { ...account, type: "steam", revoked: false, access_token: "private" };
const ok = (body: unknown) => ({ status: 200, body });
const reply = (...bodies: unknown[]) => { for (const body of bodies) service.request.mockResolvedValueOnce(ok(body)); };
const calls = () => service.request.mock.calls.map(([method, path]) => `${method} ${path}`);

function start(bucket = 1, user = {}) {
  emit("READY", { user: { id: "10", ...user }, guilds: [], session_id: "session",
    apex_experiments: { assignments: { 1: { "10": { assignments: [[murmurhash3("2026-12-steam-friend-matching-desktop"), bucket]] } } } } });
}
let controller: AbortController;
let session: ReturnType<typeof steamSession>;
beforeEach(() => {
  start();
  controller = new AbortController();
  session = steamSession(controller.signal);
});
afterEach(() => {
  setStreamerMode({ enabled: false });
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("teens and unassigned accounts never reach Steam matching", async () => {
  for (const [bucket, age] of [[0, 3], [-1, null], [4, 3], [1, 2], [3, 5]] as const) expect(steamAvailable(bucket, age)).toBe(false);
  for (const [bucket, age] of [[1, undefined], [2, 3], [3, 4]] as const) expect(steamAvailable(bucket, age)).toBe(true);
  for (const [bucket, user] of [[0, {}], [1, { age_verification_status: 2 }], [2, { age_verification_status: 5 }]] as const) {
    start(bucket, user);
    session = steamSession(controller.signal);
    for (const call of [steamAccounts(session), savedSteamFriends(session, account), findSteamFriends(session, account),
      connectSteam(session, []), requestSteamFriend(session, "11")]) {
      await expect(call).rejects.toMatchObject({ name: "AbortError" });
    }
  }
  expect(service.request).not.toHaveBeenCalled();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("accounts keep only the fields the panel shows and skip revoked links", async () => {
  reply([raw, { ...raw, id: "77", revoked: true }, { ...raw, type: "twitch" }, { ...raw, id: "../78" }]);
  await expect(steamAccounts(session)).resolves.toEqual([account]);
});

test("reading saved suggestions never starts a search or changes the connection", async () => {
  const user = (id: string) => ({ id, username: `person${id}`, discriminator: "0" });
  const steam = [{ platform_type: "steam", name: "Alice" }];
  reply([{ suggested_user: user("11"), reasons: steam }, { suggested_user: user("12"), reasons: [{ platform_type: "contacts", name: "Phone name" }] },
    { suggested_user: user("10"), reasons: steam }, { suggested_user: user("13/x"), reasons: steam }, { suggested_user: user("14"), reasons: steam }]);
  const details = { accountId: "76", owner: "10", matches: [
    { suggested_user_id: "11", steam_name: "alice_76", steam_display_name: "\u200bAlice\u200b", steam_avatar_url: "https://evil.example/a.png" },
    { suggested_user_id: "14", friend_since: "2025-11-30T23:59:59Z", steam_avatar_url: "https://media.discordapp.net/a.png" },
    { suggested_user_id: "99", steam_name: "Not a suggestion" },
  ] };
  const rows = await savedSteamFriends(session, account, details);
  expect(calls()).toEqual(["GET /friend-suggestions"]);
  expect(rows.map((r) => r.user.id)).toEqual(["11", "14"]);
  expect(rows[0]).toMatchObject({ secondary: "alice_76", avatar: undefined, since: undefined });
  expect(rows[1]).toMatchObject({ primary: "Alice", secondary: undefined, avatar: "proxied:https://media.discordapp.net/a.png", since: new Date("2025-11-30T23:59:59Z") });
  expect(getUser("11")).toBeUndefined();
});

test("details from another Steam or Discord account do not label suggestions", async () => {
  const body = [{ suggested_user: { id: "11", username: "a" }, reasons: [{ platform_type: "steam" }] }];
  for (const other of [{ accountId: "77", owner: "10" }, { accountId: "76", owner: "12" }]) {
    reply(body);
    const [row] = await savedSteamFriends(session, account, { ...other, matches: [{ suggested_user_id: "11", steam_name: "Private" }] });
    expect(row.primary).toBeUndefined();
  }
});

test("a search needs approval before it turns on friend sync, and visibility stays a separate choice", async () => {
  const off = { ...raw, friend_sync: false, visibility: 0 };
  reply([off]);
  await expect(prepareSteamSearch(session, account, { sync: false, display: true })).rejects.toThrow(/not approved/);
  expect(calls()).toEqual(["GET /users/@me/connections"]);
  service.request.mockClear();
  reply([off], off, [{ ...raw, visibility: 0 }]);
  await expect(prepareSteamSearch(session, account, { sync: true, display: false })).resolves.toMatchObject({ friend_sync: true, visibility: 0 });
  expect(service.request.mock.calls[1]).toEqual(["PATCH", "/users/@me/connections/steam/76", null, { friend_sync: true }]);
  service.request.mockClear();
  reply([raw]);
  await prepareSteamSearch(session, account, { sync: false, display: true });
  expect(calls()).toEqual(["GET /users/@me/connections"]);
});

test("settings the server did not accept, or a replaced account, stop the search", async () => {
  const off = { ...raw, friend_sync: false };
  reply([off], off, [off]);
  await expect(prepareSteamSearch(session, account, { sync: true, display: false })).rejects.toThrow(/not confirmed/);
  for (const list of [[{ ...off, id: "77" }], [off, { ...off, id: "77" }], [{ ...off, name: "Other" }], [{ ...off, verified: false }], []]) {
    service.request.mockClear();
    reply(list);
    await expect(prepareSteamSearch(session, account, { sync: true, display: true })).rejects.toThrow(/changed/);
    expect(service.request).toHaveBeenCalledOnce();
  }
});

test("closing the dialog, a new login or Streamer Mode discards a pending search", async () => {
  for (const stop of [() => controller.abort(), () => start(), () => setStreamerMode({ enabled: true, hidePersonalInformation: true }),
    () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" }), () => emit("USER_UPDATE", { id: "10", age_verification_status: 2 })]) {
    setStreamerMode({ enabled: false });
    start();
    controller = new AbortController();
    session = steamSession(controller.signal);
    let finish: (value: unknown) => void = () => undefined;
    service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const result = findSteamFriends(session, account);
    stop();
    finish(ok({ status: "ok", steam_matches: [] }));
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  }
});

test("opens only the Steam OpenID endpoint with one Discord callback", async () => {
  for (const invalid of [url.replace("steamcommunity.com", "steamcommunity.com.example"), url.replace("discord.com", "discord.com.example"),
    url.replace("openid/login", "login"), url.replace("/steamcommunity", "/name@steamcommunity"), url + "&openid.return_to=other",
    url.replace("%3Fstate%3Dopaque", "")]) {
    reply({ url: invalid });
    await expect(connectSteam(session, [])).rejects.toThrow(/Invalid Steam/);
  }
  expect(service.open).not.toHaveBeenCalled();
});

test("linking waits for Discord to confirm the handoff and one new account", async () => {
  vi.useFakeTimers();
  reply({ url }, { handoff_status: 0 }, { handoff_status: 2 }, [raw]);
  const link = connectSteam(session, []);
  await expect(connectSteam(session, [])).rejects.toThrow(/already started/);
  await vi.advanceTimersByTimeAsync(1000);
  await expect(link).resolves.toEqual([account]);
  expect(service.open).toHaveBeenCalledExactlyOnceWith(url);
  expect(service.request.mock.calls[1]).toEqual(["GET", "/connections/steam/callback/session-handoff", { state: ["opaque"] }, undefined]);

  reply({ url }, { handoff_status: 2 }, [raw]);
  await expect(connectSteam(session, [account])).rejects.toThrow(/not confirmed/);
  reply({ url }, { handoff_status: 2 }, [raw]);
  await expect(connectSteam(session, [account], account.id)).resolves.toEqual([account]);
  reply({ url }, { handoff_status: 1 });
  await expect(connectSteam(session, [])).rejects.toThrow(/failed/);
});

test("linking stops polling when it is closed or takes 5 minutes", async () => {
  vi.useFakeTimers();
  service.request.mockImplementation(async (_, path: string) => ok(path.endsWith("authorize") ? { url } : { handoff_status: 0 }));
  const closed = expect(connectSteam(session, [])).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(2500);
  controller.abort();
  await closed;
  const polls = service.request.mock.calls.length;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(service.request).toHaveBeenCalledTimes(polls);

  const late = expect(connectSteam(steamSession(new AbortController().signal), [])).rejects.toThrow(/timed out/);
  await vi.advanceTimersByTimeAsync(300_000);
  await late;
});

test("a suggestion cannot accept a pending request, unblock someone or send twice", async () => {
  for (const type of [RelationshipType.FRIEND, RelationshipType.BLOCKED, RelationshipType.INCOMING_REQUEST, RelationshipType.OUTGOING_REQUEST]) {
    emit("RELATIONSHIP_ADD", { type, id: "11" });
    await expect(requestSteamFriend(session, "11")).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  emit("RELATIONSHIP_REMOVE", { id: "11" });
  service.requestWithOptions.mockResolvedValueOnce({ status: 204, body: null });
  await requestSteamFriend(session, "11");
  expect(service.request).not.toHaveBeenCalled();
  expect(service.requestWithOptions).toHaveBeenCalledExactlyOnceWith("PUT", "/users/@me/relationships/11", null,
    { from_friend_suggestion: true }, { context: { location: "add_friend_steam_modal" }, captcha: undefined });
});

test("the Steam name is sent only as the note that was approved", async () => {
  expect(steamRequestNote({ ...account, name: " Wren \n Bird " })).toBe("Your friend Wren Bird on Steam");
  expect(steamRequestNote({ ...account, name: "x".repeat(120) })).toBeUndefined();
  expect(steamRequestNote({ ...account, verified: false })).toBeUndefined();
  const note = "Your friend Wren on Steam";
  reply([{ ...raw, name: "Renamed" }]);
  await expect(requestSteamFriend(session, "11", { account, note })).rejects.toThrow(/changed/);
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  reply([raw]);
  service.requestWithOptions.mockResolvedValueOnce({ status: 204, body: null });
  await requestSteamFriend(session, "11", { account, note });
  expect(service.requestWithOptions.mock.calls[0][3]).toEqual({ from_friend_suggestion: true, note });
});
