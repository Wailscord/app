import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { subscriberServers, type ConnectionData } from "@/discord/connections";
import { emit } from "../dispatcher";
import { isJoinedGuild } from "../guild";
import { fetchConnections, fetchSettingsConnections, joinSubscriberServer } from "./connections";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const integration = {
  id: "301", type: "twitch", account: { id: "74", name: "the_creator", email: "secret" },
  guild: { id: "40", name: "Book club", icon: null, vanity_url_code: "private" },
};
const subscriber: ConnectionData = {
  type: "twitch", id: "visitor", name: "reader", verified: true, revoked: false,
  visibility: 0, metadata_visibility: 0, show_activity: false, friend_sync: false, integrations: [integration],
};
const user = { id: "20", username: "reader", discriminator: "0", avatar: null };
const ok = { status: 200, body: [subscriber] };
const abort = { name: "AbortError" };
const open = () => true;
const joined = () => emit("GUILD_CREATE", { id: "40", name: "Book club", joined_at: "2026-02-01", roles: [], members: [{ user_id: user.id, roles: [] }] });

beforeEach(() => {
  emit("READY", { user, guilds: [], session_id: "fixture", auth_session_id_hash: "fixture" });
  native.request.mockResolvedValue(ok);
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only settings sees sanitized subscriber servers, independently of profile visibility", async () => {
  expect((await fetchConnections())[0]).not.toHaveProperty("servers");
  const [account] = await fetchSettingsConnections();
  expect(account.servers).toEqual([{ id: "301", type: "twitch", account: { id: "74", name: "the_creator" },
    guild: { id: "40", name: "Book club", icon: null } }]);
  expect(JSON.stringify(account)).not.toMatch(/secret|private/);
  expect(subscriberServers({ ...subscriber, integrations: [integration, { ...integration, guild: { ...integration.guild, id: "999" } }] })).toEqual([]);
  const bad = [null, 1, {}, ...["", "0", "..", "123/join", "01", "18446744073709551616"].map((id) => ({ ...integration, id })),
    { ...integration, guild: { id: "1", name: "spoof\u202e" } }, { ...integration, account: { name: "bad", id: ".." } },
    { ...integration, type: "youtube" }];
  for (const row of bad) expect(subscriberServers({ ...subscriber, integrations: [row] })).toEqual([]);
  expect(subscriberServers({ ...subscriber, type: "reddit", integrations: [{ ...integration, type: "reddit" }] })).toEqual([]);
});

test.each([["twitch", "301"], ["youtube", "302"], ["twitch", "twitch-partners"]])("%s subscriber rechecks eligibility and posts only the reviewed integration %s", async (type, id) => {
  native.request.mockResolvedValue({ status: 200, body: [{ ...subscriber, type, integrations: [{ ...integration, type, id }] }] });
  const [account] = await fetchSettingsConnections();
  native.request.mockClear().mockResolvedValueOnce({ status: 200, body: [{ ...subscriber, type, integrations: [{ ...integration, type, id }] }] })
    .mockResolvedValueOnce({ status: 204, body: null });
  await joinSubscriberServer(account, account.servers[0], open);
  expect(native.request.mock.calls).toEqual([["GET", "/users/@me/connections", null, undefined], ["POST", `/integrations/${id}/join`, null, undefined]]);
  expect(isJoinedGuild("40")).toBe(false);
  joined();
  expect(isJoinedGuild("40")).toBe(true);
  await expect(joinSubscriberServer(account, account.servers[0], open)).rejects.toMatchObject(abort);
  expect(native.request).toHaveBeenCalledTimes(2);
});

test("a revoked, unverified, removed or reassigned connection can't redirect a pending join", async () => {
  const [account] = await fetchSettingsConnections();
  for (const change of [{ revoked: true }, { verified: false }, { id: "different" }, { name: "different" }, { integrations: [] },
    { integrations: [{ ...integration, account: { ...integration.account, id: "75" } }] },
    { integrations: [{ ...integration, guild: { ...integration.guild, id: "41" } }] },
    { integrations: [{ ...integration, guild: { ...integration.guild, name: "Renamed" } }] }]) {
    native.request.mockResolvedValueOnce({ status: 200, body: [{ ...subscriber, ...change }] });
    await expect(joinSubscriberServer(account, account.servers[0], open)).rejects.toMatchObject(abort);
  }
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test.each(["close", "login", "connections", "membership"])("a %s change during the private preflight prevents a second submission", async (change) => {
  const [account] = await fetchSettingsConnections();
  let active = true;
  const pending = joinSubscriberServer(account, account.servers[0], () => active);
  const duplicate = joinSubscriberServer(account, account.servers[0], open);
  if (change === "close") active = false;
  if (change === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "fixture" });
  if (change === "connections") emit("USER_CONNECTIONS_UPDATE", {});
  if (change === "membership") joined();
  await expect(duplicate).rejects.toMatchObject(abort);
  await expect(pending).rejects.toMatchObject(abort);
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET"]);
});

test("revocation during step-up invalidates the join instead of resubmitting it", async () => {
  const [account] = await fetchSettingsConnections();
  native.request.mockResolvedValueOnce(ok).mockResolvedValueOnce({ status: 403, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(({ ticket }, verify) => {
    emit("USER_CONNECTIONS_UPDATE", {});
    return verify({ ticket, mfa_type: "totp", data: "" });
  });
  await expect(joinSubscriberServer(account, account.servers[0], open)).rejects.toMatchObject(abort);
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});
