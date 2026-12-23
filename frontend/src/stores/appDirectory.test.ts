import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLocale } from "@/i18n";
import {
  getDirectoryGuildIds, loadDirectoryApplication, loadDirectoryCategories, loadDirectoryCollections,
  loadDirectoryGuildIds, loadDirectorySearch, loadSimilarApplications,
} from "./appDirectory";
import { emit } from "./dispatcher";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const app = { id: "10", name: "Tuner" };
const other = { id: "20", name: "Chords" };
const start = Date.parse("2026-10-25T12:00:00Z");
function ready(id = "1") {
  emit("READY", { user: { id }, guilds: [], session_id: `session-${id}` });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  service.request.mockReset();
  ready();
});
afterEach(async () => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await setLocale("en-US");
});

test("active web collections order tied positions by ID and skip gallery, non-app and unresolved items", async () => {
  const row = { position: 2, type: 1, title: "Music", application_directory_collection_items: [
    { position: 3, id: "18", type: 1, application: other }, { position: 3, id: "17", type: 1, application: app },
    { position: 1, id: "24", type: 2, application: other }, { position: 0, id: "16", type: 1, application: null },
  ] };
  service.request.mockResolvedValue({ status: 200, body: [
    { ...row, id: "70" }, { ...row, id: "99", position: 1 }, { ...row, id: "60" }, { ...row, id: "80", type: 3 },
  ] });
  const collections = await loadDirectoryCollections();
  expect(collections?.map((row) => row.id)).toEqual(["99", "60", "70"]);
  expect(collections?.[0].applications).toEqual([app, other]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/application-directory-static/collections", {
    surface: ["1"], active_state: ["1"], platform: ["4"], locale: ["en-US"], cache: ["true"],
  }, undefined);
});

test("counts and page one are independent even for All; filtering never changes server totals", async () => {
  service.request.mockResolvedValue({ status: 200, body: {
    results: [{ type: 2, data: other }, { type: 1, data: app }], result_count: 63, num_pages: 2, counts_by_category: { 4: 8 },
  } });
  const [results] = await Promise.all([
    loadDirectorySearch("piano"), loadDirectorySearch("piano", 4), loadDirectorySearch("piano", 0, 1), loadDirectorySearch("piano", undefined, 1),
  ]);
  expect(results).toEqual({ applications: [app], count: 63, pages: 2, counts: { 4: 8 } });
  await loadDirectorySearch("piano", 4, 2);
  const query = { query: ["piano"], source: ["0"], locale: ["en-US"] };
  expect(service.request.mock.calls.map(([, , params]) => params)).toEqual([
    query, { ...query, category_id: ["0"], page: ["1"], page_size: ["48"] }, { ...query, category_id: ["4"], page: ["2"], page_size: ["48"] },
  ]);
});

test("old locale and replacement READY responses cannot replace a new category list", async () => {
  const switching = setLocale("de");
  service.request.mockReturnValueOnce(switching.then(() => ({ status: 200, body: [{ id: 4, name: "Music" }] })));
  const old = loadDirectoryCategories();
  await switching;
  const categories = [{ id: 4, name: "Musik" }];
  service.request.mockResolvedValue({ status: 200, body: categories });
  expect(await loadDirectoryCategories()).toEqual(categories);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/application-directory-static/categories", { locale: ["de"] }, undefined);
  expect(await old).toBeUndefined();
  expect(await loadDirectoryCategories()).toEqual(categories);
  vi.setSystemTime(start + 600_000);
  const previous = loadDirectoryCategories();
  ready();
  expect(await previous).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("preview never replaces the live detail and failed or mismatched details remain retryable", async () => {
  const draft = { ...app, name: "Preview" };
  service.request.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 200, body: other })
    .mockResolvedValueOnce({ status: 200, body: app }).mockResolvedValueOnce({ status: 200, body: draft });
  expect(await loadDirectoryApplication(app.id)).toBeUndefined();
  expect(await loadDirectoryApplication(app.id)).toBeUndefined();
  expect(await loadDirectoryApplication(app.id)).toEqual(app);
  expect(await loadDirectoryApplication(app.id, true)).toEqual(draft);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/application-directory-static/applications/10", { locale: ["en-US"], nocache: ["true"] }, undefined);
  vi.setSystemTime(start + 599_999);
  expect(await loadDirectoryApplication(app.id)).toEqual(app);
  expect(service.request.mock.calls[2][2]).toEqual({ locale: ["en-US"] });
  expect(service.request).toHaveBeenCalledTimes(4);
});

test("similar apps omit pagination, refresh after ten minutes and evict least recently used IDs", async () => {
  service.request.mockResolvedValue({ status: 200, body: { applications: [other] } });
  for (let id = 1; id <= 20; id++) await loadSimilarApplications(String(id));
  expect(await loadSimilarApplications("1")).toEqual([other]);
  await loadSimilarApplications("21");
  await loadSimilarApplications("1");
  await loadSimilarApplications("2");
  expect(service.request).toHaveBeenCalledTimes(22);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/application-directory-static/applications/2/similar", { locale: ["en-US"] }, undefined);
  vi.setSystemTime(start + 600_000);
  await loadSimilarApplications("2");
  expect(service.request).toHaveBeenCalledTimes(23);
});

test("mutual guilds respect gateway changes during the initial request and across a reconnect", async () => {
  service.request.mockResolvedValue({ status: 200, body: { 51: [app.id, app.id], 52: [app.id, other.id] } });
  const pending = loadDirectoryGuildIds();
  emit("INTEGRATION_DELETE", { guild_id: "52", application_id: app.id });
  emit("INTEGRATION_CREATE", { guild_id: "53", application: app });
  await Promise.all([pending, loadDirectoryGuildIds()]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/users/@me/guilds/integration-application-ids", null, undefined);
  expect(getDirectoryGuildIds(app.id)).toEqual(["51", "53"]);
  expect(getDirectoryGuildIds(other.id)).toEqual(["52"]);
  emit("INTEGRATION_DELETE", { guild_id: "51", application_id: app.id });
  emit("INTEGRATION_CREATE", { guild_id: "53", application: app });
  ready();
  vi.setSystemTime(start + 86_399_999);
  await loadDirectoryGuildIds();
  expect(getDirectoryGuildIds(app.id)).toEqual(["53"]);
  vi.setSystemTime(start + 86_400_000);
  await loadDirectoryGuildIds();
  expect(getDirectoryGuildIds(app.id)).toEqual(["51", "52"]);
  ready("2");
  expect(getDirectoryGuildIds(app.id)).toEqual([]);
});

test("a server exit wins over a late mutual response, but an outage and reconnect retain the index", async () => {
  service.request.mockResolvedValue({ status: 200, body: { 51: [app.id, other.id], 52: [app.id], 53: [other.id] } });
  const pending = loadDirectoryGuildIds();
  emit("GUILD_DELETE", { id: "51" });
  emit("GUILD_DELETE", { id: "52", unavailable: true });
  emit("INTEGRATION_CREATE", { guild_id: "51", application: other });
  await pending;
  expect(getDirectoryGuildIds(app.id)).toEqual(["52"]);
  expect(getDirectoryGuildIds(other.id)).toEqual(["53", "51"]);
  emit("CONNECTION_CLOSED", null);
  expect(getDirectoryGuildIds(app.id)).toEqual([]);
  emit("INTEGRATION_CREATE", { guild_id: "54", application: app });
  emit("CONNECTION_OPEN", null);
  expect(getDirectoryGuildIds(app.id)).toEqual(["52"]);
  emit("GUILD_DELETE", { id: "53" });
  ready();
  expect(getDirectoryGuildIds(other.id)).toEqual(["51"]);
  emit("LOGOUT", null);
  ready();
  expect(getDirectoryGuildIds(other.id)).toEqual([]);
});

test("integration 429 delays survive reconnects but not logout, and old requests cannot poison the next session", async () => {
  service.request.mockResolvedValue({ status: 429, body: { retry_after: 1.5 } });
  await loadDirectoryGuildIds();
  ready();
  vi.setSystemTime(start + 1499);
  await loadDirectoryGuildIds();
  expect(service.request).toHaveBeenCalledTimes(1);
  vi.setSystemTime(start + 1500);
  await loadDirectoryGuildIds();
  expect(service.request).toHaveBeenCalledTimes(2);
  emit("LOGOUT", null);
  ready();
  const old = loadDirectoryGuildIds();
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  await old;
  service.request.mockResolvedValue({ status: 200, body: { 51: [app.id] } });
  await loadDirectoryGuildIds();
  expect(getDirectoryGuildIds(app.id)).toEqual(["51"]);
  expect(service.request).toHaveBeenCalledTimes(4);
});
