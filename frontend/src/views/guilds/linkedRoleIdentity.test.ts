import { afterAll, afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { mockConnections } from "@/platform/mock/rest/connections";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { beginProviderIdentityConsent } from "@/stores/actions/appInstall";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { reviewRoleIdentity, roleIdentity } from "./linkedRoleIdentity";
import { changeLinkedRole, checkEligibility, meetsRequirements, roleSession } from "./linkedRoleRequirements";

const service = vi.hoisted(() => {
  vi.stubGlobal("location", new URL("https://localhost/?mock&stage=connected&gameCommands=provider"));
  return { request: vi.fn() };
});
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const { id, role, members } = G.lounge;
const club = role["Moonvale Club"];
const provider = "github";
const sdk = "managed_platform.application_identities.write";
const path = "/oauth2/authorize";
const posts = () => service.request.mock.calls.filter(([method]) => method === "POST");
const account = () => mockConnections(state.mockState()).accounts.find((entry) => entry.type === provider);
const eligibility = () => checkEligibility(id, club);
async function start(mounted = () => true) {
  const [rule] = (await eligibility())[0];
  const identity = roleIdentity(rule);
  assert(identity);
  return reviewRoleIdentity(roleSession(), id, club, identity, mounted);
}
beforeEach(() => {
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
  emit("READY", structuredClone(buildSnapshot(state.mockState())));
});
afterEach(() => { emit("LOGOUT", {}); vi.restoreAllMocks(); });
afterAll(() => vi.unstubAllGlobals());

test("the provider grants exactly the requested user scopes, never the role or bot permissions", async () => {
  const review = await start();
  assert(review);
  expect(review.account).toMatchObject({ name: account()?.name, id: account()?.id });
  const query = { client_id: [review.application.id], scope: [`${sdk} activities.write`] };
  expect(service.request).toHaveBeenCalledWith("GET", path, { ...query, integration_type: ["1"], connected_account_provider: [provider] }, undefined);
  expect(posts()).toEqual([]);
  expect(meetsRequirements(await eligibility())).toBe(false);
  expect(await review.authorize()).toMatchObject({ acknowledged: true });
  expect(meetsRequirements(await eligibility())).toBe(true);
  expect(members.find((m) => m.user_id === ME.id)?.roles).not.toContain(club);
  await expect(review.authorize()).rejects.toThrow();
  expect(posts()).toEqual([
    ["POST", path, query, { permissions: "0", authorize: true, integration_type: 1, connected_account_provider: provider, location_context: expect.any(Object) }],
    ["POST", `/applications/${review.application.id}/disclosures`, null, { disclosures: [1] }],
  ]);
});

test("revoked, missing, ambiguous or swapped connections never authorize the app", async () => {
  const original = account();
  assert(original);
  const accounts = mockConnections(state.mockState()).accounts;
  original.revoked = true;
  expect(await start()).toBeUndefined();
  original.revoked = false;
  const review = await start();
  assert(review);
  accounts.push({ ...original, id: "different" });
  await expect(start()).rejects.toThrow(/Ambiguous/);
  accounts.splice(accounts.indexOf(original), 1);
  await expect(review.authorize()).rejects.toThrow(/changed/);
  accounts.pop();
  expect(await start()).toBeUndefined();
  expect(posts()).toEqual([]);
});

test("a different role requirement, closed review, login replacement or role deletion invalidates consent", async () => {
  let open = true;
  const stale = await start(() => open);
  assert(stale);
  open = false;
  await expect(stale.authorize()).rejects.toThrow();
  const changed = await start();
  assert(changed);
  service.request.mockImplementationOnce(request).mockReturnValueOnce({ status: 200, body: [[{ connection_type: "spotify", result: false }]] });
  await expect(changed.authorize()).rejects.toThrow(/changed/);
  const previous = await start();
  assert(previous);
  emit("READY", structuredClone(buildSnapshot(state.mockState())));
  await expect(previous.authorize()).rejects.toThrow();
  const deleted = await start();
  assert(deleted);
  emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: club });
  await expect(deleted.authorize()).rejects.toThrow();
  await expect(changeLinkedRole(roleSession(), id, club, "assign")).rejects.toThrow();
  expect(posts()).toEqual([]);
});

test("disabled providers, hidden apps and non-identity grants cannot open a connected-account consent", async () => {
  const base = (await eligibility())[0][0];
  expect(roleIdentity({ ...base, application_id: "426537812993638400" })).toBeUndefined();
  expect(roleIdentity({ ...base, connection_type: "application" })).toBeUndefined();
  const panel = privatePanelSession(() => true);
  const before = service.request.mock.calls.length;
  for (const [platform, scopes] of [["instagram", [sdk]], ["unknown", [sdk]], [provider, [sdk, "bot"]], [provider, [sdk, "identify"]],
    [provider, [sdk, sdk]], [provider, ["activities.write"]], [provider, ["application_identities.write"]], [provider, []]] as [string, string[]][]) {
    expect(roleIdentity({ ...base, identity_connected_account_type: platform, identity_auth_required_scopes: scopes })?.account).toBeUndefined();
    await expect(beginProviderIdentityConsent(panel, "123", platform, scopes)).rejects.toThrow();
  }
  expect(service.request).toHaveBeenCalledTimes(before);
});
