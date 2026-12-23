import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getDirectoryEmbed, loadDirectoryEmbed } from "./appDirectoryEmbed";
import { loadActivityLink } from "./activityLinks";
import { emit } from "./dispatcher";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const app = { id: "10", name: "Tuner", is_discoverable: true };
function ready() {
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "session", auth_session_id_hash: "account" });
}

let now = Date.UTC(2026, 9, 25, 12);
beforeEach(() => {
  vi.useFakeTimers({ now });
  service.request.mockReset();
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  now = Date.now() + 2000;
  vi.useRealTimers();
});

test("application and activity cards share five workers and ten starts per two seconds", async () => {
  service.request.mockImplementation(async (_method, path: string) => {
    const id = path.split("/").at(-2);
    return { status: 200, body: path.endsWith("/embed") ? { ...app, id } : { application_id: "12", link_id: "0-2", title: "Berries" } };
  });
  const batch = Array.from({ length: 10 }, (_, i) => loadDirectoryEmbed(String(10 + i)));
  const queued = loadActivityLink("12", "0-2");
  expect(service.request).toHaveBeenCalledTimes(5);
  await vi.advanceTimersByTimeAsync(1999);
  expect(service.request).toHaveBeenCalledTimes(10);
  expect(getDirectoryEmbed("19")?.name).toBe("Tuner");
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all(batch);
  expect((await queued)?.title).toBe("Berries");
  expect(service.request).toHaveBeenCalledTimes(11);
});

test("a click promotes one queued activity, reauthentication cancels all remaining work", async () => {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  service.request.mockImplementation(async (_method, path: string) => {
    if (path.endsWith("/embed")) await hold;
    return { status: 200, body: { application_id: "12", link_id: "1-5", title: "Campfire" } };
  });
  const batch = Array.from({ length: 7 }, (_, i) => loadDirectoryEmbed(String(10 + i)));
  const clicked = loadActivityLink("12", "1-5");
  const stale = loadActivityLink("12", "1-6");
  expect(service.request).toHaveBeenCalledTimes(5);
  expect((await loadActivityLink("12", "1-5", "open"))?.title).toBe("Campfire");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  release();
  expect(await Promise.all([...batch, clicked, stale])).toEqual(Array(9).fill(undefined));
  await vi.advanceTimersByTimeAsync(4000);
  expect(service.request).toHaveBeenCalledTimes(6);
});
test("simultaneous cards share one embed GET and refresh after ten minutes", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: app }).mockResolvedValueOnce({ status: 200, body: { ...app, name: "Tuned" } });
  const load = () => loadDirectoryEmbed(app.id);
  expect(await Promise.all([load(), load()])).toEqual([app, app]);
  vi.advanceTimersByTime(599_999);
  expect(await load()).toEqual(app);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/application-directory/applications/10/embed", null, undefined);
  vi.advanceTimersByTime(1);
  expect((await load())?.name).toBe("Tuned");
});

test.each([400, 404])("invalid embed status %i suppresses retries until a new session", async (status) => {
  service.request.mockResolvedValueOnce({ status }).mockResolvedValueOnce({ status: 200, body: app });
  await loadDirectoryEmbed(app.id);
  vi.advanceTimersByTime(900_000);
  expect(await loadDirectoryEmbed(app.id)).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
  ready();
  expect(await loadDirectoryEmbed(app.id)).toEqual(app);
});

test("a failed refresh retains the last valid card, but never substitutes another ID", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: app }).mockResolvedValueOnce({ status: 503 })
    .mockResolvedValueOnce({ status: 200, body: { ...app, id: "11" } });
  await loadDirectoryEmbed(app.id);
  vi.advanceTimersByTime(600_000);
  expect(await loadDirectoryEmbed(app.id)).toEqual(app);
  ready();
  expect(await loadDirectoryEmbed(app.id)).toBeUndefined();
  expect(getDirectoryEmbed("11")).toBeUndefined();
});

test("reauthentication discards in-flight application metadata, even on the same connection", async () => {
  service.request.mockResolvedValue({ status: 200, body: app });
  const pending = loadDirectoryEmbed(app.id);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  expect(await pending).toBeUndefined();
  expect(getDirectoryEmbed(app.id)).toBeUndefined();
  expect(await loadDirectoryEmbed(app.id)).toEqual(app);
  emit("CONNECTION_CLOSED", null);
  expect(getDirectoryEmbed(app.id)).toBeUndefined();
  await loadDirectoryEmbed(app.id);
  expect(service.request).toHaveBeenCalledTimes(2);
});
