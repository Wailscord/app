import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { appInstallLink } from "@/discord/appInstallLink";
import { Permissions } from "@/utils/permissions";
import { loadApplication } from "../applications";
import { emit } from "../dispatcher";
import { appInstallURL, beginAppInstall, beginOAuth, canInstallApp, installPermissions } from "./appInstall";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const user = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const params = { scopes: ["bot"], permissions: String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES) };
const app: DirectoryApplication = { id: "123", name: "Garden", icon: null, integration_types_config: {
  0: { oauth2_install_params: params }, 1: { oauth2_install_params: { scopes: ["applications.commands"] } },
} };
test("copying a bot install link respects custom URLs and only expands legacy permissions", () => {
  const legacy = { id: app.id, name: app.name, install_params: { scopes: ["bot", "applications.commands"], permissions: "8192" } };
  const url = "https://discord.com/oauth2/authorize?client_id=123";
  expect(appInstallURL(legacy)).toBe(`${url}&permissions=8192&scope=bot+applications.commands`);
  expect(appInstallURL({ ...legacy, ...app })).toBe(url);
  expect(appInstallURL({ ...app, custom_install_url: "https://garden.example/connect" })).toBe("https://garden.example/connect");
});

test("malformed custom destinations never fall through to a different install method", () => {
  for (const custom_install_url of ["", "https://", "https:///evil.test", "https://example.org@evil.test", "https://example.org\\@evil.test", "https://example.org/\u202efoo", "http://example.org"]) {
    expect(canInstallApp({ ...app, custom_install_url })).toBe(false);
  }
  expect(canInstallApp({ ...app, custom_install_url: "https://example.org/install?guild=123" })).toBe(true);
});

const endpoint = "/oauth2/authorize", receipt = "/applications/123/disclosures";
const grants = { application: app, user, guilds: [{ id: "50", name: "Garden Club", permissions: "8" }, { id: "51", name: "Unjoined", permissions: "8" }] };
const allowed = { location: "https://discord.com/oauth2/authorized" };
const posts = () => native.request.mock.calls.filter(([method]) => method === "POST");
const ok = (body: unknown) => ({ status: 200, body });
function ready() {
  emit("READY", { user, guilds: [{ id: "50", owner_id: user.id, features: [], roles: [{ id: "50", permissions: "0" }],
    joined_at: "2025-01-01", members: [{ user_id: user.id, joined_at: "2025-01-01", roles: [] }] }], session_id: "s", auth_session_id_hash: "hash" });
}
function start(mounted = () => true) {
  native.request.mockResolvedValueOnce(ok(app)).mockResolvedValueOnce(ok({ disclosures: [1, 2] }));
  return beginAppInstall(app, mounted);
}
async function consent(index = 0, mounted = () => true) {
  const { targets } = await start(mounted);
  native.request.mockResolvedValueOnce(ok(grants));
  return targets[index].select();
}

beforeEach(ready);
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("project membership follows live and preview reassignment and expires with the account", async () => {
  const preview = { ...app, id: "124", custom_install_url: "https://garden.example/connect" };
  const update = (id: string, application_id: string, preview_application_id?: string) =>
    emit("CONJURING_PROJECT_UPDATE", { project_id: id, project: { id, application_id, preview_application_id } });
  update("p", app.id, preview.id);
  expect(canInstallApp(app)).toBe(false);
  expect(canInstallApp(preview)).toBe(false);
  await expect(beginAppInstall(app, () => true)).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
  emit("CONJURING_PROJECT_UPDATE", { project_id: "p", running: true });
  emit("CONJURING_PROJECT_UPDATE", { project_id: "p", project: { id: "else", application_id: "125" } });
  expect(canInstallApp(app)).toBe(false);
  update("p", preview.id);
  expect(canInstallApp(app)).toBe(true);
  expect(canInstallApp(preview)).toBe(false);
  update("q", preview.id);
  emit("CONJURING_PROJECT_UPDATE", { project_id: "p", removed: true });
  expect(canInstallApp(preview)).toBe(false);
  emit("CONJURING_PROJECT_UPDATE", { project_id: "q", removed: true });
  expect(canInstallApp(preview)).toBe(true);
  update("p", app.id);
  emit("LOGOUT", null);
  ready();
  expect(canInstallApp(app)).toBe(true);
});

test.each(["public", "project"])("new %s metadata retires pending approval even when the directory omitted the project", async (source) => {
  const review = await consent(1);
  if (source === "public") {
    native.request.mockResolvedValueOnce(ok([{ ...app, conjure_project_id: "p" }]));
    await loadApplication(app.id);
  } else emit("CONJURING_PROJECT_UPDATE", { project_id: "p", project: { id: "p", preview_application_id: app.id } });
  expect(canInstallApp(app)).toBe(false);
  await expect(review.authorize("50", 0n)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
});

function linked(search: string, details: DirectoryApplication = app, mounted = () => true) {
  native.request.mockResolvedValueOnce(ok(details)).mockResolvedValueOnce(ok({ disclosures: [1] }));
  const link = appInstallLink(`?client_id=123${search}`);
  if (!link) throw new Error("Invalid install fixture");
  return beginAppInstall(link, mounted);
}

test("unscoped links resolve both configured targets but explicit commands stay on the requested integration", async () => {
  const picker = await linked("");
  expect(picker.targets.map((target) => target.type)).toEqual([1, 0]);
  const personal = await linked("&scope=applications.commands&integration_type=1");
  expect(personal.targets.map((target) => target.type)).toEqual([1]);
  native.request.mockResolvedValueOnce(ok(grants));
  const review = await personal.targets[0].select();
  expect(review).toMatchObject({ type: 1, scopes: ["applications.commands"], permissions: 0n, guilds: [] });
  await expect(review.authorize("50", 0n)).rejects.toThrow();
  const guild = await linked("&scope=applications.commands");
  native.request.mockResolvedValueOnce(ok(grants));
  expect(await guild.targets[0].select()).toMatchObject({ type: 0, scopes: ["applications.commands"], permissions: 0n });
  expect(posts()).toEqual([]);
});

test("a locked server link can only grant checked bits to its reviewed server", async () => {
  const query = "&scope=bot&guild_id=50&disable_guild_select=true&permissions=2048";
  const { targets } = await linked(query);
  expect(targets.map((target) => target.type)).toEqual([0]);
  native.request.mockResolvedValueOnce(ok(grants));
  const review = await targets[0].select();
  expect(review).toMatchObject({ lockedGuildId: "50", permissions: Permissions.SEND_MESSAGES, scopes: ["bot", "applications.commands"] });
  await expect(review.authorize("51", 0n)).rejects.toThrow();
  await expect(review.authorize("50", Permissions.VIEW_CHANNEL)).rejects.toThrow();
  expect(posts()).toEqual([]);
  native.request.mockResolvedValueOnce(ok(allowed)).mockResolvedValueOnce(ok(null));
  await review.authorize("50", 0n);
  expect(posts()[0][3]).toMatchObject({ guild_id: "50", permissions: "0", integration_type: 0 });
  const denied = await linked(query.replace("guild_id=50", "guild_id=51"));
  native.request.mockResolvedValueOnce(ok(grants));
  await expect(denied.targets[0].select()).rejects.toThrow(/server/);
  expect(posts().map((row) => row[1])).toEqual([endpoint, receipt]);
});

test("a link cannot substitute the install type, project identity or custom installer", async () => {
  const serverOnly = { ...app, integration_types_config: undefined, install_params: params };
  await expect(linked("&scope=applications.commands&integration_type=1", serverOnly)).rejects.toThrow();
  for (const patch of [{ id: "124" }, { conjure_project_id: "55" }, { custom_install_url: "https://example.org/install" },
    { content_classification: { developer_age_restricted: true } }, { integration_types_config: undefined }]) {
    await expect(linked("&scope=bot", { ...app, ...patch })).rejects.toThrow();
  }
  const legacy = await linked("&scope=bot", serverOnly);
  native.request.mockResolvedValueOnce(ok(grants));
  const review = await legacy.targets[0].select();
  expect(review.permissions).toBe(0n);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
  await expect(review.authorize("50", 0n)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
});

test("an install needs affirmative age eligibility for both public and OAuth-only restrictions", async () => {
  const restricted = { ...app, content_classification: { developer_age_restricted: true } };
  expect(canInstallApp(restricted)).toBe(false);
  const picker = await linked("");
  native.request.mockResolvedValueOnce(ok({ ...grants, application: restricted }));
  await expect(picker.targets[0].select()).rejects.toThrow();
  emit("USER_UPDATE", { id: user.id, nsfw_allowed: true });
  const fromProfile = await linked("", restricted);
  native.request.mockResolvedValueOnce(ok(grants));
  const fromProfileReview = await fromProfile.targets[0].select();
  native.request.mockResolvedValueOnce(ok({ ...grants, application: restricted }));
  const fromConsent = await picker.targets[0].select();
  emit("USER_UPDATE", { id: user.id, nsfw_allowed: false });
  await expect(fromProfileReview.authorize(undefined, 0n)).rejects.toMatchObject({ name: "AbortError" });
  await expect(fromConsent.authorize(undefined, 0n)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
});

test("a late public restriction cancels approval even if the install and OAuth records omitted it", async () => {
  const review = await consent();
  native.request.mockResolvedValueOnce(ok([{ ...app, content_classification: { discord_classifications: "8" } }]));
  await loadApplication(app.id);
  expect(canInstallApp(app)).toBe(false);
  await expect(review.authorize(undefined, 0n)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
  emit("USER_UPDATE", { id: user.id, nsfw_allowed: true });
  expect(canInstallApp(app)).toBe(true);
});

test("a public refresh cannot discard the directory's age restriction during consent", async () => {
  emit("USER_UPDATE", { id: user.id, nsfw_allowed: true });
  native.request.mockResolvedValueOnce(ok(app)).mockResolvedValueOnce(ok({ disclosures: [] })).mockResolvedValueOnce(ok(grants));
  const picker = await beginAppInstall({ ...app, content_classification: { developer_age_restricted: true } }, () => true);
  const target = picker.targets.find((target) => target.type === 1);
  if (!target) throw new Error("Missing user installation");
  const review = await target.select();
  emit("USER_UPDATE", { id: user.id, nsfw_allowed: false });
  await expect(review.authorize(undefined, 0n)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
});

test("account consent does not grant guild permissions or submit until confirmed", async () => {
  const review = await consent();
  expect(review.type).toBe(1);
  expect(review.guilds).toEqual([]);
  await expect(review.authorize("50", 0n)).rejects.toThrow();
  await expect(review.authorize(undefined, Permissions.VIEW_CHANNEL)).rejects.toThrow();
  expect(posts()).toEqual([]);
  native.request.mockResolvedValueOnce(ok(allowed)).mockResolvedValueOnce(ok(null));
  expect(await review.authorize(undefined, 0n)).toMatchObject({ acknowledged: true });
  expect(posts()).toEqual([
    ["POST", endpoint, { client_id: [app.id], scope: ["applications.commands"] }, { authorize: true, integration_type: 1, permissions: "0",
      location_context: { guild_id: "10000", channel_id: "10000", channel_type: 10000 } }],
    ["POST", receipt, null, { disclosures: [1, 2] }],
  ]);
});

test("bot verification and install counts come from the consent response for this application", async () => {
  const plan = await start();
  const bot = { id: app.id, public_flags: 1 << 16, approximate_guild_count: 77 };
  const choose = (fields: object, index = 1) => {
    native.request.mockResolvedValueOnce(ok({ ...grants, bot, ...fields }));
    return plan.targets[index].select();
  };
  expect(await choose({})).toMatchObject({ verifiedBot: true, guildCount: 77 });
  expect(await choose({ application: { ...app, approximate_guild_count: 0 } })).toMatchObject({ verifiedBot: true, guildCount: 0 });
  expect(await choose({ bot: { ...bot, public_flags: 0 } })).toMatchObject({ verifiedBot: false, guildCount: 77 });
  expect(await choose({ bot: { ...bot, id: "987" } })).toMatchObject({ verifiedBot: undefined, guildCount: undefined });
  expect((await choose({ application: { ...app, approximate_guild_count: -1 } })).guildCount).toBeUndefined();
  expect((await choose({}, 0)).guildCount).toBeUndefined();
  expect(posts()).toEqual([]);
});

test("a server manager cannot grant permissions omitted by the authorization server", async () => {
  const plan = await start();
  const permissions = Permissions.MANAGE_GUILD | Permissions.VIEW_CHANNEL;
  native.request.mockResolvedValueOnce(ok({ ...grants, guilds: [{ id: "50", name: "Garden Club", permissions: String(permissions) }] }));
  const review = await plan.targets[1].select();
  expect(review.guilds[0].permissions).toBe(permissions);
  await expect(review.authorize("50", Permissions.SEND_MESSAGES)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
});

test("server grants include commands, only checked permissions and only a manageable joined guild", async () => {
  const review = await consent(1);
  expect(review.guilds.map((row) => row.id)).toEqual(["50"]);
  expect(installPermissions(review.permissions)).toEqual(["VIEW_CHANNEL", "SEND_MESSAGES"]);
  expect(native.request.mock.calls.at(-1)?.[2]).toEqual({ client_id: [app.id], integration_type: ["0"], scope: ["bot applications.commands"] });
  await expect(review.authorize("51", 0n)).rejects.toThrow();
  await expect(review.authorize("50", Permissions.MANAGE_GUILD)).rejects.toThrow();
  expect(posts()).toEqual([]);
  native.request.mockResolvedValueOnce(ok(allowed)).mockResolvedValueOnce({ status: 503, body: {} });
  expect(await review.authorize("50", Permissions.VIEW_CHANNEL)).toMatchObject({ acknowledged: false });
  await expect(review.authorize("50", 0n)).rejects.toThrow();
  expect(posts().map((call) => call[1])).toEqual([endpoint, receipt]);
  expect(posts()[0][3]).toMatchObject({ guild_id: "50", permissions: "1024", authorize: true, integration_type: 0 });
});

test("loss of server access, closed dialogs and replacement sessions invalidate approval", async () => {
  const server = await consent(1);
  emit("GUILD_DELETE", { id: "50" });
  await expect(server.authorize("50", 0n)).rejects.toThrow();
  let mounted = true;
  const personal = await consent(0, () => mounted);
  mounted = false;
  await expect(personal.authorize(undefined, 0n)).rejects.toMatchObject({ name: "AbortError" });
  const stale = await consent();
  ready();
  await expect(stale.authorize(undefined, 0n)).rejects.toMatchObject({ name: "AbortError" });
  expect(posts()).toEqual([]);
});

test("consent cannot expand authority through public app refresh, redirect or account substitution", async () => {
  const plan = await start();
  for (const mismatch of [{ user: { id: "18" } }, { application: { ...app, id: "987" } }, { redirect_uri: "https://example.com/" }]) {
    native.request.mockResolvedValueOnce(ok({ ...grants, ...mismatch }));
    await expect(plan.targets[0].select()).rejects.toThrow();
  }
  expect(canInstallApp({ ...app, custom_install_url: "javascript:alert()" })).toBe(false);
  const project = { ...app, conjure_project_id: "99" };
  expect(canInstallApp(project)).toBe(false);
  await expect(beginAppInstall(project, () => true)).rejects.toThrow();
  native.request.mockResolvedValueOnce(ok({ ...app, id: "456" })).mockResolvedValueOnce(ok({ disclosures: [1] }));
  await expect(beginAppInstall(app, () => true)).rejects.toThrow();
  expect(posts()).toEqual([]);
});

test("legacy bot consent rejects unsupported scopes and unknown permission or disclosure bits", async () => {
  for (const change of [{ scopes: ["identify", "bot"] }, { permissions: String(1n << 61n) }, { permissions: "-1" }]) {
    native.request.mockResolvedValueOnce(ok({ disclosures: [] }));
    const plan = await beginAppInstall({ ...app, integration_types_config: undefined, install_params: { ...params, ...change } }, () => true);
    await expect(plan.targets[0].select()).rejects.toThrow();
  }
  native.request.mockResolvedValueOnce(ok(app)).mockResolvedValueOnce(ok({ disclosures: [3] }));
  await expect(beginAppInstall(app, () => true)).rejects.toThrow();
  expect(native.request.mock.calls.some((row) => row[1] === endpoint)).toBe(false);
});

test.each(["https://discord.com/oauth2/authorized?error=denied", "https://example.com/oauth2/authorized"])("does not acknowledge or replay a rejected redirect %s", async (location) => {
  const review = await consent();
  native.request.mockResolvedValueOnce(ok({ location }));
  await expect(review.authorize(undefined, 0n)).rejects.toThrow();
  await expect(review.authorize(undefined, 0n)).rejects.toThrow();
  expect(posts().map((call) => call[1])).toEqual([endpoint]);
});

const callback = "https://example.org/cb";
const oauth = (scopes: string[], change = {}) => ({ kind: "oauth" as const, clientId: app.id, scopes, permissions: "0", locked: false,
  grant: { response_type: "code", redirect_uri: callback, state: "s" }, ...change });
function reviewOAuth(scopes: string[], change = {}) {
  native.request.mockResolvedValueOnce(ok({ disclosures: [] })).mockResolvedValueOnce(ok({ ...grants, redirect_uri: callback }));
  return beginOAuth(oauth(scopes, change), () => true);
}

test("a sign-in link returns to its own redirect, and refusing it reports that to the site", async () => {
  const review = await reviewOAuth(["identify", "email"]);
  expect(review).toMatchObject({ needsGuild: false, redirect: callback });
  native.request.mockResolvedValueOnce(ok({ location: `${callback}?code=abc&state=s` })).mockResolvedValueOnce(ok(null));
  expect((await review.authorize(undefined, 0n)).location.href).toBe(`${callback}?code=abc&state=s`);
  const refused = await reviewOAuth(["identify"]);
  native.request.mockResolvedValueOnce(ok({ location: `${callback}?error=access_denied` }));
  await refused.deny();
  expect(posts().at(-1)).toMatchObject(["POST", endpoint, { response_type: ["code"], redirect_uri: [callback], state: ["s"] }, { authorize: false }]);
});

test("a grant that answers with another site is not opened", async () => {
  const review = await reviewOAuth(["identify"]);
  native.request.mockResolvedValueOnce(ok({ location: "https://example.net/cb?code=abc" }));
  await expect(review.authorize(undefined, 0n)).rejects.toThrow();
});

test("a webhook needs a channel in a server the user manages", async () => {
  const review = await reviewOAuth(["webhook.incoming"]);
  expect(review.scopes).toEqual([]);
  await expect(review.authorize("50", 0n)).rejects.toThrow();
  await expect(review.authorize(undefined, 0n, "51")).rejects.toThrow();
  native.request.mockResolvedValueOnce(ok({ location: callback })).mockResolvedValueOnce(ok(null));
  await review.authorize("50", 0n, "51");
  expect(posts()[0][3]).toMatchObject({ guild_id: "50", webhook_channel_id: "51", authorize: true });
});

test("unknown scopes and bot permissions stop before the review", async () => {
  await expect(beginOAuth(oauth(["identify", "everything"]), () => true)).rejects.toThrow("Invalid scope: everything");
  await expect(beginOAuth(oauth(["bot"], { permissions: String(1n << 61n) }), () => true)).rejects.toThrow("Invalid permission");
  expect(native.request).not.toHaveBeenCalled();
});
