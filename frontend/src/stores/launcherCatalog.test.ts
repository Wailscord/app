import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLocale } from "@/i18n";
import { emit } from "./dispatcher";
import { getApplication } from "./applications";
import { loadApplicationCover } from "./applicationCovers";
import { applicationAssetURL } from "@/utils/cdn";
import { currentDeveloperShelf, loadDeveloperShelf, markDeveloperActivityUsed } from "./developerShelf";
import { mergeSettingsLocal } from "./userSettings";
import { resumeGatewaySession } from "./lurking";
import {
  launcherActivityLabel, launcherAppCurrent,
  launcherCatalog, launcherSearchApps, launcherTestMode, loadLauncherCollections, loadLauncherHydration, loadLauncherSearchPage, loadLauncherShelf,
} from "./launcherCatalog";
import { authorizeApplicationTestMode, resetApplicationTestMode } from "./testMode";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => `proxy:${url}` }));

const bot = { id: "10", name: "Tuner" };
const game = { id: "20", name: "Rhythm", embedded_surfaces: [0] };
const other = { id: "30", name: "Keyboard", embedded_surfaces: [0] };
const activity = (application_id: string) => ({ application_id, supported_platforms: ["web"] });
function ready(id = "1") {
  emit("READY", { user: { id }, guilds: [], session_id: `session-${id}`, auth_session_id_hash: `auth-${id}` });
}

beforeEach(() => {
  service.request.mockReset();
  ready();
});
afterEach(async () => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
  await setLocale("en-US");
});

test("ordered text collections append only activities absent from every section and keep the full shelf for matching", async () => {
  vi.stubGlobal("devicePixelRatio", 2);
  const item = { id: "101", type: 1, position: 0, application: bot };
  const row = { id: "11", position: 0, type: 6, title: "Featured", flags: 1, application_directory_collection_items: [
    { ...item, id: "102", application: null }, { ...item, id: "103", type: 2, application: other },
    { ...item, image_hash: "cover_1", flags: 1 }, { ...item, id: "104" },
  ] };
  const later = { ...row, id: "12", type: 5, flags: 0, title: "Play", application_directory_collection_items: [
    { ...item, application: game, image_hash: "../unsafe" },
  ] };
  service.request.mockResolvedValueOnce({ status: 200, body: [later, row] });
  const rows = await loadLauncherCollections();
  await loadLauncherCollections();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/application-directory-static/collections", {
    surface: ["2"], active_state: ["1"], platform: ["4"], locale: ["en-US"], cache: ["true"],
  }, undefined);
  const shelf = { activities: [activity(game.id), activity(other.id), activity(other.id)], applications: [game, other],
    assets: { [other.id]: [{ name: "embedded_cover", id: "90" }] } };
  service.request.mockResolvedValueOnce({ status: 200, body: shelf });
  const { sections, activities } = launcherCatalog(rows, await loadLauncherShelf(), undefined, true);
  expect(activities).toEqual([game, other]);
  expect(sections.map((s) => [s.title, s.look, s.items.map((item) => item.app)])).toEqual([
    ["Featured", "medium", [bot, other]], ["Play", "large", [game]],
  ]);
  expect(sections[0].items[0]).toMatchObject({ promoted: true,
    image: "proxy:https://cdn.discordapp.com/app-assets/application-directory/collection-items/101/cover_1.webp?size=1024" });
  expect(sections[0].items[1].image).toBeUndefined();
  const cover = await loadApplicationCover(other.id);
  expect(applicationAssetURL(other.id, cover, 600, "webp")).toBe("proxy:https://cdn.discordapp.com/app-assets/30/90.webp?size=600");
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(sections[1].items[0].image).toBeUndefined();
});

test("public covers coalesce across surfaces, expire after one hour and retry on transport errors", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  try {
    service.request.mockResolvedValueOnce({ status: 200, body: [{ name: "embedded_cover", id: "77" }] });
    expect(await Promise.all([loadApplicationCover(game.id), loadApplicationCover(game.id)])).toEqual(["77", "77"]);
    clock.mockReturnValue(3_601_000);
    expect(await loadApplicationCover(game.id)).toBe("77");
    expect(service.request).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(3_601_001);
    service.request.mockResolvedValueOnce({ status: 503, body: {} }).mockResolvedValueOnce({ status: 200, body: [] });
    expect(await loadApplicationCover(game.id)).toBeNull();
    expect(await loadApplicationCover(game.id)).toBeNull();
    expect(await loadApplicationCover(game.id)).toBeNull();
    expect(service.request).toHaveBeenCalledTimes(3);
  } finally { clock.mockRestore(); }
});

test("a shelf supersedes pending cover lookups, but a replaced session cannot seed the new cache", async () => {
  let finish!: (value: unknown) => void;
  const body = { activities: [activity(game.id)], assets: { [game.id]: [{ name: "embedded_cover", id: "55" }] } };
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce({ status: 200, body });
  const late = loadApplicationCover(game.id);
  await loadLauncherShelf();
  finish({ status: 200, body: [{ name: "embedded_cover", id: "44" }] });
  expect(await late).toBe("55");
  expect(await loadApplicationCover(game.id)).toBe("55");

  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const shelf = loadLauncherShelf();
  ready();
  finish({ status: 200, body });
  await shelf;
  service.request.mockResolvedValueOnce({ status: 200, body: [{ name: "embedded_cover", id: "../private" }] });
  expect(await loadApplicationCover(game.id)).toBeNull();
  expect(await loadApplicationCover("../private")).toBeNull();
  expect(service.request).toHaveBeenCalledTimes(4);
});

test("application promotions use exact current bits, independently of collection item promotions", () => {
  const legacy = { ...bot, flags: 1 << 29 };
  const flags = (1n << 63n) | (1n << 29n);
  const apps = [legacy, { ...legacy, id: "11", flags_new: "0" }, { ...legacy, id: "12", flags_new: "invalid" },
    { ...bot, id: "13", flags_new: String(flags - 1n) }, { ...bot, id: "14", flags_new: String(flags) }];
  const row = { ...play, application_directory_collection_items: apps.map((application, position) => ({
    id: application.id, position, type: 1, application,
  })) };
  const { sections } = launcherCatalog([row], undefined, undefined, true);
  expect(sections[0].items.map((item) => item.promoted)).toEqual([true, false, false, false, true]);
});

test("activity labels use the open web time window without changing the rank of an expired promotion", () => {
  const from = Date.UTC(2026, 2, 1), until = from + 60_000;
  const web = { label_type: 1, label_from: new Date(from).toISOString(), label_until: new Date(until).toISOString() };
  const labeled = (patch: Partial<typeof web> = {}) => ({ ...other,
    embedded_activity_config: { client_platform_config: { web: { ...web, ...patch } }, shelf_rank: 1 } });
  const app = labeled();
  expect(launcherActivityLabel(app, from)).toEqual({ next: from + 1 });
  expect(launcherActivityLabel(app, from + 1)).toEqual({ key: "y2b7CA", next: until });
  expect(launcherActivityLabel(labeled({ label_type: 2 }), until - 1)).toEqual({ key: "/qdhkk", next: until });
  expect(launcherActivityLabel(app, until)).toBeUndefined();
  expect(launcherActivityLabel({ ...app, embedded_surfaces: [1] }, from + 1)).toBeUndefined();
  for (const patch of [{ label_type: 3 }, { label_from: "bad" }, { label_until: web.label_from }, { label_until: "" }]) {
    expect(launcherActivityLabel(labeled(patch), from + 1)).toBeUndefined();
  }
  const shelf = { activities: [activity(game.id), activity(app.id)], applications: [game, app] };
  expect(launcherCatalog([], shelf, undefined, true).activities).toEqual([app, game]);
});

test("shelf refresh coalesces in-flight opens, keeps DMs unscoped, and hydrates distinct IDs together", async () => {
  const body = { activities: [activity(game.id), activity(other.id), activity(game.id)], applications: [game] };
  service.request.mockResolvedValue({ status: 200, body });
  const [shelf] = await Promise.all([loadLauncherShelf("44"), loadLauncherShelf("44")]);
  await loadLauncherShelf("44");
  await loadLauncherShelf();
  expect(service.request.mock.calls.map(([, path, query]) => [path, query])).toEqual([
    ["/activities/shelf", { guild_id: ["44"] }], ["/activities/shelf", { guild_id: ["44"] }], ["/activities/shelf", null],
  ]);
  const ranked = { ...other, embedded_activity_config: { client_platform_config: { web: { label_type: 2 } }, shelf_rank: 1 } };
  service.request.mockResolvedValueOnce({ status: 200, body: [ranked] });
  if (!shelf) throw new Error("Missing activity shelf");
  const hydrated = await loadLauncherHydration(shelf.ids);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/applications/public", { application_ids: [game.id, other.id] }, undefined);
  expect(launcherCatalog([], shelf, hydrated, null).activities).toEqual([ranked, game]);
});

test("age changes re-filter cached recommendations and activities without treating an unknown age as denied", () => {
  const adult = { ...game, content_classification: { discord_classifications: "16" } };
  const shelf = { applications: [adult, other, bot], activities: [activity(game.id), { ...activity(other.id), requires_age_gate: true },
    { application_id: bot.id, supported_platforms: ["ios"] }, activity("999")] };
  const rows = [{ id: "111", title: "Try", position: 1, type: 4, flags: 1,
    application_directory_collection_items: [{ id: "100", position: 1, type: 1, application: adult }] }];
  expect(launcherCatalog(rows, shelf, undefined, false)).toEqual({ sections: [], activities: [] });
  const visible = launcherCatalog(rows, shelf, undefined, null);
  expect(visible.activities).toEqual([adult, other]);
  expect(visible.sections[0].look).toBe("row");
  expect(visible.sections[0].items.map((item) => item.app)).toEqual([adult, other]);
});

const privateApp = { id: "40", name: "Unlisted", description: null, is_discoverable: false, embedded_surfaces: [0],
  embedded_activity_config: { application_id: "40", supported_platforms: ["web"] } };
const play = { id: "111", title: "Play", position: 1, type: 6, flags: 1, application_directory_collection_items: [] };

const developer = (developerMode: boolean) => mergeSettingsLocal({ appearance: { developerMode } });

test("developer discovery reads MAIN team cards once per session, without granting Test Mode or filling the public cache", async () => {
  expect(await loadDeveloperShelf()).toBeUndefined();
  expect(service.request).not.toHaveBeenCalled();
  developer(true);
  const draft = { ...privateApp, description: "Team draft", cover_id: "96" };
  service.request.mockResolvedValueOnce({ status: 200, body: [draft, { ...game, name: "My game" },
    { ...other, embedded_activity_config: { supported_platforms: ["ios"] } }, { ...bot, embedded_surfaces: [1] }] });
  const [first, second] = await Promise.all([loadDeveloperShelf(), loadDeveloperShelf()]);
  if (!first) throw new Error("Missing developer shelf");
  expect(second).toBe(first);
  expect(await loadDeveloperShelf()).toBe(first);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/applications-with-assets", { with_team_applications: ["true"] }, undefined);
  expect(launcherTestMode()).toBeUndefined();
  expect(getApplication(draft.id)).toBeUndefined();
  const publicShelf = { applications: [game, other], activities: [activity(game.id), activity(other.id)] };
  const { activities, sections } = launcherCatalog([play], publicShelf, undefined, true, undefined, first);
  expect(activities.map((app) => app.name)).toEqual([draft.name, "My game", other.name]);
  expect(sections[0].items.map((item) => item.inDevelopment)).toEqual([true, true, false]);
  const card = sections[0].items[0];
  expect(applicationAssetURL(card.app.id, card.teamCover, 600, "webp")).toBe("proxy:https://cdn.discordapp.com/app-assets/40/96.webp?size=600");
  expect(launcherCatalog([{ ...play, flags: 0 }], publicShelf, undefined, true, undefined, first).sections).toEqual([]);
  developer(false);
  expect(launcherAppCurrent(draft, undefined, first)).toBe(false);
  service.request.mockResolvedValueOnce({ status: 200, body: [] });
  expect(await loadApplicationCover(draft.id)).toBeNull();
  expect(service.request).toHaveBeenLastCalledWith("GET", "/oauth2/applications/40/assets", null, undefined);
  expect(launcherCatalog([play], publicShelf, undefined, true, undefined, first).activities).toEqual([game, other]);
});

test("card restrictions survive public duplicates, curation and test authorization", async () => {
  developer(true);
  const restricted = { ...game, content_classification: { discord_classifications: 16 } };
  service.request.mockResolvedValueOnce({ status: 200, body: [restricted, { ...other, embedded_activity_config: { requires_age_gate: true } }] });
  const developers = await loadDeveloperShelf();
  const rows = [{ ...play, application_directory_collection_items: [{ id: "100", position: 0, type: 1, application: game }] }];
  const authorized = { ...game, name: "Explicit test", embedded_activity_config: activity(game.id) };
  await authorize(authorized);
  const catalog = (age: boolean) => launcherCatalog(rows, undefined, undefined, age, launcherTestMode(), developers);
  expect(catalog(true).sections[0].items.map((item) => item.app.name)).toEqual(["Explicit test", other.name]);
  expect(catalog(false)).toEqual({ sections: [], activities: [] });
  emit("USER_UPDATE", { id: "1", nsfw_allowed: false });
  expect(launcherAppCurrent(game, launcherTestMode(), developers)).toBe(false);
});

test("developer recency belongs to one account and only contains the IDs it launched", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key) });
  service.request.mockResolvedValue({ status: 200, body: [game, other] });
  const order = async () => {
    developer(true);
    const shelf = await loadDeveloperShelf();
    return launcherCatalog([play], undefined, undefined, true, undefined, shelf).activities.map((app) => app.id);
  };
  expect(await order()).toEqual([game.id, other.id]);
  markDeveloperActivityUsed(bot.id);
  markDeveloperActivityUsed(other.id);
  expect(storage.get("DeveloperActivityShelfStore:1")).toBe('["30"]');
  expect(await order()).toEqual([other.id, game.id]);
  ready("2");
  expect(await order()).toEqual([game.id, other.id]);
  ready();
  expect(await order()).toEqual([other.id, game.id]);
});

test.each(["settings", "auth", "account", "ready", "gateway", "disconnect"])("a late team response cannot outlive %s replacement", async (change) => {
  developer(true);
  let finish!: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const previous = loadDeveloperShelf();
  if (change === "settings") developer(false);
  if (change === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "auth-1" });
  if (change === "account") ready("2");
  if (change === "ready") ready();
  if (change === "gateway") await resumeGatewaySession(async () => "replacement");
  if (change === "disconnect") emit("CONNECTION_CLOSED", null);
  developer(true);
  service.request.mockResolvedValueOnce({ status: 200, body: [other] });
  const current = await loadDeveloperShelf();
  finish({ status: 200, body: [game] });
  expect(await previous).toBeUndefined();
  if (change === "disconnect") {
    expect(current).toBeUndefined();
    expect(service.request).toHaveBeenCalledTimes(1);
  } else {
    if (!current) throw new Error("Missing replacement shelf");
    expect(currentDeveloperShelf(current)).toBe(true);
    expect(await loadDeveloperShelf()).toBe(current);
    expect([...current.values()]).toEqual([other]);
  }
});

test("failed private discovery can be retried and an empty successful list stays cached", async () => {
  developer(true);
  service.request.mockResolvedValueOnce({ status: 403 }).mockResolvedValueOnce({ status: 200, body: [] });
  expect(await loadDeveloperShelf()).toBeUndefined();
  expect((await loadDeveloperShelf())?.size).toBe(0);
  expect((await loadDeveloperShelf())?.size).toBe(0);
  expect(service.request).toHaveBeenCalledTimes(2);
});

async function authorize(app: { id: string; name: string }) {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: app });
  expect(await authorizeApplicationTestMode(app.id, "http://localhost:3000")).toEqual(app);
}

test("an authorized, unlisted MAIN activity leads the shelf without displacing curated apps or reordering ordinary promotions", async () => {
  const ranked = { ...other, embedded_activity_config: { client_platform_config: { web: { label_type: 1 } }, shelf_rank: 1 } };
  const shelf = { activities: [activity(game.id), activity(other.id)], applications: [game, ranked] };
  const rows = [{ ...play, application_directory_collection_items: [{ id: "100", position: 1, type: 1, application: bot }] }];
  await authorize(privateApp);
  const mode = launcherTestMode();
  const { sections, activities } = launcherCatalog(rows, shelf, undefined, false, mode);
  expect(activities).toEqual([mode?.app, ranked, game]);
  expect(sections[0].items.map((item) => [item.app.name, item.inDevelopment])).toEqual([
    [bot.name, false], [privateApp.name, true], [other.name, false], [game.name, false],
  ]);
  expect(activities[0].description).toBeUndefined();
  expect(launcherCatalog([], undefined, undefined, true, mode).activities).toEqual([mode?.app]);
  expect(launcherCatalog([{ ...play, flags: 0 }], shelf, undefined, true, mode).sections).toEqual([]);
  resetApplicationTestMode();
  expect(launcherCatalog(rows, shelf, undefined, false, launcherTestMode()).activities).toEqual([ranked, game]);
});

test("matching shelf, hydrated and curated copies cannot replace the authorized record or duplicate the app", async () => {
  await authorize(privateApp);
  const stale = { ...game, id: privateApp.id, name: "Old" };
  const shelf = { activities: [activity(stale.id), activity(stale.id)], applications: [stale] };
  const rows = [play, { ...play, id: "112", flags: 0, application_directory_collection_items: [
    { id: "100", position: 1, type: 1, application: stale, flags: 1 },
  ] }];
  const mode = launcherTestMode();
  const { sections, activities } = launcherCatalog(rows, shelf, [stale], true, mode);
  expect(activities).toEqual([mode?.app]);
  expect(sections.map((section) => section.items.map((item) => item.app))).toEqual([[mode?.app]]);
  expect(sections[0].items[0]).toMatchObject({ inDevelopment: true, promoted: true });
  resetApplicationTestMode();
  expect(launcherCatalog(rows, shelf, [stale], true, launcherTestMode()).sections[0].items[0]).toMatchObject({ app: stale, inDevelopment: false });
});

test.each([
  { embedded_surfaces: [] }, { embedded_surfaces: [1] }, { embedded_activity_config: null },
  { embedded_activity_config: {} }, { embedded_activity_config: { supported_platforms: ["ios"] } },
  { embedded_activity_config: { supported_platforms: "web" } },
  { embedded_activity_config: { supported_platforms: ["web"], application_id: game.id } },
])("test mode requires its own MAIN web config, not another public record %#", async (changes) => {
  const app = { ...privateApp, ...changes };
  await authorize(app);
  const alternate = { ...game, id: privateApp.id, embedded_activity_config: privateApp.embedded_activity_config };
  expect(launcherCatalog([play], undefined, [alternate], true, launcherTestMode())).toEqual({ activities: [], sections: [] });
});

test.each([
  { embedded_activity_config: { ...privateApp.embedded_activity_config, requires_age_gate: true } },
  { content_classification: { discord_classifications: "16" } },
  { content_classification: { agency_ratings: { esrb: { rating: 5 } } } },
])("changing age eligibility hides private activities and prevents stale selections %#", async (changes) => {
  const app = { ...privateApp, ...changes };
  await authorize(app);
  const mode = launcherTestMode();
  const incoming = { ...game, id: app.id };
  const shelf = { activities: [activity(app.id)], applications: [incoming] };
  const catalog = (allowed: boolean | null) => launcherCatalog([play], shelf, [incoming], allowed, mode);
  expect(catalog(true).activities).toEqual([mode?.app]);
  expect(catalog(null).activities).toEqual([mode?.app]);
  expect(catalog(false)).toEqual({ sections: [], activities: [] });
  emit("USER_UPDATE", { id: "1", nsfw_allowed: false });
  expect(launcherAppCurrent(incoming, mode)).toBe(false);
});

test("denied replacements keep the active app, but reauthorization, reset and account retirement invalidate its clicks", async () => {
  const visible = () => launcherCatalog([play], undefined, undefined, true, launcherTestMode()).activities.map((app) => app.id);
  await authorize(privateApp);
  const first = launcherTestMode();
  const stale = { id: privateApp.id, name: privateApp.name };
  expect(launcherAppCurrent(stale, first)).toBe(true);
  service.request.mockResolvedValueOnce({ status: 403 });
  await authorizeApplicationTestMode(game.id, "http://localhost:3000");
  expect(visible()).toEqual([privateApp.id]);
  expect(launcherAppCurrent(stale, first)).toBe(true);
  await authorize(privateApp);
  expect(launcherAppCurrent(stale, first)).toBe(false);
  const replacement = launcherTestMode();
  resetApplicationTestMode();
  expect(visible()).toEqual([]);
  expect(launcherAppCurrent(stale, replacement)).toBe(false);
  expect(launcherCatalog([play], undefined, undefined, true, replacement).activities).toEqual([]);
  await authorize(privateApp);
  const last = launcherTestMode();
  ready("2");
  expect(visible()).toEqual([]);
  expect(launcherAppCurrent(stale, last)).toBe(false);
});

test("launcher search keeps apps and activities, skips connections and duplicates and uses raw page boundaries", async () => {
  const results = [{ type: 1, data: bot }, { type: 3, data: other }, { type: 2, data: game }];
  service.request.mockResolvedValue({ status: 200, body: { results, num_pages: 9 } });
  const first = await loadLauncherSearchPage("tuner & keys", "45", 1);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/application-directory-static/search", {
    query: ["tuner & keys"], guild_id: ["45"], page: ["1"], locale: ["en-US"], integration_type: ["1"],
    min_user_install_command_count: ["1"], exclude_apps_with_custom_install_url: ["true"], exclude_non_embedded_apps: ["false"],
    exclude_embedded_apps_without_primary_entry_point_app_command: ["true"], source: ["1"],
  }, undefined);
  expect(first).toEqual({ apps: [bot, game], more: true });
  const adult = { ...other, content_classification: { developer_age_restricted: true } };
  service.request.mockResolvedValueOnce({ status: 200, body: { results: [{ type: 2, data: game }, { type: 1, data: adult }], num_pages: 2 } });
  const second = await loadLauncherSearchPage("tuner & keys", "45", 2);
  if (!first || !second) throw new Error("Missing launcher search page");
  expect(second.more).toBe(false);
  expect(launcherSearchApps([first, second], false)).toEqual([bot, game]);
  expect(launcherSearchApps([first, second], true)).toEqual([bot, game, adult]);
  expect((await loadLauncherSearchPage("all", undefined, 5))?.more).toBe(false);
  expect(service.request.mock.lastCall?.[2]).not.toHaveProperty("guild_id");
  service.request.mockResolvedValueOnce({ status: 200, body: { results: [], num_pages: 9 } });
  expect((await loadLauncherSearchPage("all", undefined, 2))?.more).toBe(false);
});

test("late locale and account results cannot replace the next session and disconnected requests stay offline", async () => {
  const body = { results: [{ type: 1, data: bot }], num_pages: 1 };
  const switching = setLocale("de");
  service.request.mockReturnValueOnce(switching.then(() => ({ status: 200, body })));
  const late = loadLauncherSearchPage("test", "42", 1);
  await switching;
  expect(await late).toBeUndefined();
  service.request.mockResolvedValue({ status: 200, body });
  await loadLauncherSearchPage("test", "42", 1);
  expect(service.request.mock.lastCall?.[2].locale).toEqual(["de"]);
  const old = loadLauncherSearchPage("test", "43", 1);
  ready("2");
  expect(await old).toBeUndefined();
  expect(await loadLauncherSearchPage("test", "42", 1)).toEqual({ apps: [bot], more: false });
  emit("CONNECTION_CLOSED", null);
  expect(await loadLauncherShelf("42")).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(4);
});
