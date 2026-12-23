import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { ME } from "@/platform/mock/fixtures/users";
import { mockConnections } from "@/platform/mock/rest/connections";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { filterAuthorizedApps } from "@/discord/connections";
import { emit } from "@/stores/dispatcher";
import { disconnectAccount, fetchAuthorizations, fetchAuthorizedApps, fetchConnectedGames, fetchConnections, fetchSettingsConnections,
  refreshConnection, revokeAuthorization, updateConnection, updateSettingsConnection } from "./connections";
import { fetchUserProfile } from "./misc";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

beforeEach(() => {
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("lists only display metadata and authorization scopes, without following up for credentials", async () => {
  const { accounts, grants } = mockConnections(state.mockState());
  Object.assign(accounts[0], { external_data: "private" });
  Object.assign(grants[0], { extra: "private" });
  Object.assign(grants[0].application, { extra: "private" });
  const [github, spotify] = await fetchConnections();
  const [app] = await fetchAuthorizations();
  expect(github).not.toHaveProperty("external_data");
  expect(github).not.toHaveProperty("metadata");
  expect(github.settings).toEqual({ visibility: true });
  expect(github).not.toHaveProperty("details");
  expect(spotify.settings).toEqual({ visibility: true, show_activity: true });
  expect(app).not.toHaveProperty("extra");
  expect(app.application).not.toHaveProperty("extra");
  expect(app.scopes).toContain("guilds.members.read");
  expect(service.request.mock.calls.map(([method, path]) => [method, path])).toEqual([
    ["GET", "/users/@me/connections"], ["GET", "/oauth2/tokens"],
  ]);
});

test("Authorized Apps shows the latest non-child grant in snowflake order and matches names, never scopes", async () => {
  const { grants } = mockConnections(state.mockState());
  grants.length = 0;
  const app = { id: "10", name: "Pixel Foundry" };
  grants.push(
    { id: "9007199254740992", application: { id: "11", name: "Lounge Planner" }, scopes: ["email"] },
    { id: "9007199254740993", application: app, scopes: ["identify"] },
    { id: "9007199254740994", application: { id: "12", name: "Child", parent_id: "10" }, scopes: ["email"] },
    { id: "1", application: app, scopes: ["email"] },
  );
  const apps = await fetchAuthorizedApps();
  expect(apps.map((row) => row.id)).toEqual(["9007199254740993", "9007199254740992"]);
  expect(filterAuthorizedApps(apps, "  pxLF  ")).toEqual([apps[0]]);
  expect(filterAuthorizedApps(apps, "email")).toEqual([]);
  expect(filterAuthorizedApps(apps, " ")).toEqual(apps);
  const list = Array.from({ length: 99 }, (_, n) => n ? apps[1] : apps[0]);
  expect(filterAuthorizedApps(list, "pxf")).toEqual([apps[0]]);
  list.push(apps[1]);
  expect(filterAuthorizedApps(list, "pxf")).toEqual([]);
  expect(filterAuthorizedApps(list, "FOUN")).toEqual([apps[0]]);
});

test("game, app and launcher lists share a current read without borrowing a replaced grant's scopes", async () => {
  const { grants } = mockConnections(state.mockState());
  const application = { id: "10", name: "Pixel", flags: 1024 };
  grants.splice(0, grants.length,
    { id: "9007199254740993", application, scopes: ["identify"] },
    { id: "9007199254740992", application, scopes: ["sdk.social_layer", "applications.commands"] },
    { id: "12", application: { id: "11", name: "Other" }, scopes: [] });
  const [games, apps, all, scoped] = await Promise.all([fetchConnectedGames(), fetchAuthorizedApps(), fetchAuthorizations(), fetchAuthorizations(["10"])]);
  expect(games).toEqual([]);
  expect(apps.map((row) => row.id)).toEqual(["9007199254740993", "12"]);
  expect(all.map((row) => row.id)).toEqual(["9007199254740993", "12"]);
  expect(scoped).toEqual([all[0]]);
  expect(service.request).toHaveBeenCalledTimes(1);
  await revokeAuthorization(all[0]);
  expect((await fetchConnectedGames()).map((game) => game.id)).toEqual(["10"]);
});

test("only settings sees the latest grant's public policies, disclosures and matching bot", async () => {
  const { grants } = mockConnections(state.mockState());
  const app = { id: "10", name: "Pixel Foundry", description: "Build a world", flags_new: String(1n << 33n),
    bot: { id: "10", username: "Foundry", bot: true, extra: "private" }, privacy_policy_url: "https://example.org/privacy",
    terms_of_service_url: "https://example.org@other.org", extra: "private" };
  grants.length = 0;
  grants.push({ id: "7", application: app, scopes: ["identify"], disclosures: [1, 42, 2] },
    { id: "6", application: { ...app, description: "Old", terms_of_service_url: "https://old.org" }, scopes: [] },
    { id: "5", application: { ...app, id: "11", flags_new: "0", privacy_policy_url: "javascript:alert(1)" }, scopes: [] });
  const [current, mismatch] = await fetchAuthorizedApps();
  expect(current).toMatchObject({ id: "7", publisher: true, description: "Build a world", botName: "Foundry", disclosures: [1, 2], privacy: app.privacy_policy_url });
  expect(current.terms).toBeUndefined();
  expect(JSON.stringify(current)).not.toContain("private");
  expect(mismatch.publisher).toBe(false);
  expect(mismatch.botName).toBeUndefined();
  expect(mismatch.privacy).toBeUndefined();
  const [shared] = await fetchAuthorizations();
  expect(shared.application).toEqual({ id: app.id, name: app.name });
  expect(shared).not.toHaveProperty("botName");
  expect(shared).not.toHaveProperty("privacy");
  expect(shared).not.toHaveProperty("disclosures");
});

test("connected games use the newest grant per app, require a social scope and flag, and exclude child apps", async () => {
  const { grants } = mockConnections(state.mockState());
  const scopes = ["identify", "sdk.social_layer"];
  grants.length = 0;
  grants.push(
    { id: "300", application: { id: "99", name: "Limited", flags: 1024, flags_new: null }, scopes: ["sdk.social_layer_presence"] },
    { id: "200", application: { id: "100", name: "Full", icon: "art", flags_new: "134217728" }, scopes },
    { id: "199", application: { id: "100", name: "Old", flags: 1024 }, scopes },
    { id: "9007199254740992", application: { id: "101", name: "Former game", flags: 1024 }, scopes },
    { id: "9007199254740993", application: { id: "101", name: "Former game", flags: 1024 }, scopes: ["identify"] },
    { id: "201", application: { id: "102", name: "Child", flags: 1024, parent_id: "100" }, scopes },
    { id: "202", application: { id: "103", name: "No integration", flags_new: "0", flags: 1024 }, scopes },
    { id: "203", application: { id: "104", name: "Wrong flag", flags: 2048 }, scopes },
    { id: "204", application: { id: "105", name: "Wrong scope", flags: 1024 }, scopes: ["sdk.social_layer_other"] },
    { id: "205", application: { id: "106", name: "Wide flags", flags_new: "9223372036854776832" }, scopes },
  );
  expect(await fetchConnectedGames()).toEqual([
    { id: "106", name: "Wide flags" },
    { id: "100", name: "Full", icon: "art" },
    { id: "99", name: "Limited" },
  ]);
});

test("hiding details keeps the account visible, hiding the account removes it from the profile, and both persist", async () => {
  const { accounts } = mockConnections(state.mockState());
  accounts[0].type = "reddit";
  const [reddit, spotify] = await fetchConnections();
  const profile = async () => (await fetchUserProfile(ME.id)).connected_accounts;
  expect((await profile())?.[0]).toHaveProperty("metadata");
  const minimal = await updateConnection(reddit, "metadata_visibility", false);
  expect((await profile())?.[0]).toMatchObject({ type: "reddit", name: reddit.name });
  expect((await profile())?.[0]).not.toHaveProperty("metadata");
  const hidden = await updateConnection(minimal, "visibility", false);
  expect(await profile()).toEqual([expect.objectContaining({ type: "spotify" })]);
  const quiet = await updateConnection(spotify, "show_activity", false);
  expect(quiet.settings).toEqual({ show_activity: false, visibility: true });
  expect(await fetchConnections()).toEqual([hidden, quiet]);
  expect(buildSnapshot(state.mockState())).not.toHaveProperty("connected_accounts");
});

test("the first private settings read still finds hidden subscriptions after routing clears startup flags", async () => {
  vi.stubGlobal("location", { search: "?mock&subscriberServers&connectionDetails" });
  const session = state.createState();
  vi.mocked(state.mockState).mockReturnValue(session);
  const ready = buildSnapshot(session);
  vi.stubGlobal("location", { search: "?mock" });
  const connections = await fetchSettingsConnections();
  expect(connections.find((row) => row.type === "spotify")?.revoked).toBe(true);
  expect(connections.find((row) => row.type === "twitch")?.servers).toContainEqual(
    expect.objectContaining({ account: { name: "orbit_workshop", id: "424243" } }),
  );
  expect(JSON.stringify([ready, await fetchUserProfile(ME.id)])).not.toMatch(/wren_stream|orbit_workshop/);
});

test("adding details refreshes just the selected account without publishing anything", async () => {
  const { accounts } = mockConnections(state.mockState());
  Object.assign(accounts[0], { type: "reddit", id: "id/with%", metadata: null, metadata_visibility: 0, access_token: "private" });
  const [reddit] = await fetchSettingsConnections();
  expect(reddit.settings).not.toHaveProperty("metadata_visibility");
  await expect(updateSettingsConnection(reddit, "metadata_visibility", true)).rejects.toThrow();
  const details = await refreshConnection(reddit);
  expect(service.request.mock.calls.map(([method, path]) => [method, path])).toEqual([
    ["GET", "/users/@me/connections"], ["POST", "/users/@me/connections/reddit/id%2Fwith%25/refresh"], ["GET", "/users/@me/connections"],
  ]);
  expect(details.settings.metadata_visibility).toBe(false);
  expect(details.details?.stats).toEqual([{ label: "SbCNox", count: 8371 }, { label: "oWM95M" }]);
  expect(JSON.stringify(details)).not.toMatch(/access_token|private|total_karma/);
  expect((await fetchUserProfile(ME.id)).connected_accounts?.[0]).not.toHaveProperty("metadata");
  const visible = await updateSettingsConnection(details, "metadata_visibility", true);
  expect(visible.details).toEqual(details.details);
  expect((await fetchUserProfile(ME.id)).connected_accounts?.[0]).toHaveProperty("metadata.total_karma", "8371");
  const hidden = await updateSettingsConnection(visible, "visibility", false);
  await expect(updateSettingsConnection(hidden, "metadata_visibility", true)).rejects.toThrow();
});

test("revoked, unverified and unsupported providers cannot publish or refresh their details", async () => {
  const { accounts } = mockConnections(state.mockState());
  accounts.push({ ...accounts[0], type: "reddit", verified: false, visibility: 0 }, { ...accounts[0], type: "reddit", revoked: true },
    { ...accounts[1], type: "amazon-music" });
  const [github, , unverified, revoked, amazon] = await fetchSettingsConnections();
  expect(revoked.details).toBeUndefined();
  expect(amazon.settings.show_activity).toBeUndefined();
  await expect(updateSettingsConnection(github, "metadata_visibility", true)).rejects.toThrow();
  for (const account of [unverified, revoked]) {
    await expect(refreshConnection(account)).rejects.toThrow();
    await expect(updateSettingsConnection(account, "visibility", true)).rejects.toThrow();
  }
  expect(service.request).toHaveBeenCalledOnce();
});

test("connection changes during refresh never use a replacement login or a different provider's details", async () => {
  const [github] = await fetchSettingsConnections();
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: [{ ...github, type: "reddit" }] });
  await expect(refreshConnection(github)).rejects.toThrow(/no longer available/);
  service.request.mockClear().mockImplementationOnce(async () => {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
    return { status: 204 };
  });
  try {
    await expect(refreshConnection(github)).rejects.toMatchObject({ name: "AbortError" });
    expect(service.request).toHaveBeenCalledOnce();
  } finally { emit("AUTH_SESSION_CHANGE", {}); }
});

test("a failed metadata refresh does not claim success or replace the account", async () => {
  const [github] = await fetchSettingsConnections();
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(refreshConnection(github)).rejects.toThrow("Denied");
  expect(await refreshConnection(github)).toEqual(github);
});

test("a provider ID with reserved URL characters addresses only that provider, including on disconnect", async () => {
  const { accounts } = mockConnections(state.mockState());
  accounts[0].id = accounts[1].id = "run&hide/?#%";
  const [github, spotify] = await fetchConnections();
  await updateConnection(github, "visibility", false);
  await disconnectAccount(github);
  await expect(disconnectAccount(github)).rejects.toMatchObject({ status: 404 });
  expect(await fetchConnections()).toEqual([spotify]);
  expect((await fetchUserProfile(ME.id)).connected_accounts).toEqual([expect.objectContaining({ type: "spotify" })]);
});

test("a refused edit leaves prior settings in place and the same change can be retried", async () => {
  const [github] = await fetchConnections();
  await expect(updateConnection(github, "show_activity", false)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(updateConnection(github, "visibility", false)).rejects.toThrow("Denied");
  expect((await fetchConnections())[0]).toEqual(github);
  expect((await updateConnection(github, "visibility", false)).settings.visibility).toBe(false);
});

test("a mismatched update response is not applied to another account", async () => {
  const [github] = await fetchConnections();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...github, id: "someone-else", visibility: 0 } });
  await expect(updateConnection(github, "visibility", false)).rejects.toThrow();
});

test("revocation targets the grant, not the application, and failures leave other access intact", async () => {
  const [grant, other] = await fetchAuthorizations();
  const before = await fetchConnections();
  service.request.mockResolvedValueOnce({ status: 429, body: { message: "Try again later" } });
  await expect(revokeAuthorization(grant)).rejects.toMatchObject({ status: 429 });
  expect(await fetchAuthorizations()).toEqual([grant, other]);
  await revokeAuthorization(grant);
  await expect(revokeAuthorization(grant)).rejects.toMatchObject({ status: 404 });
  expect(await fetchAuthorizations()).toEqual([other]);
  expect(await fetchConnections()).toEqual(before);
});
