import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadActivityLink } from "./activityLinks";
import { emit } from "./dispatcher";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const managed = { application_id: "10", link_id: "0-123", title: "Harvest", description: "Pick berries", custom_id: "farm:1", asset_id: "57" };
const quick = { application_id: "10", link_id: "1-123", title: "Visit", asset_path: "10/123/farm-1.png" };
const load = () => loadActivityLink("10", "0-123");
function ready() {
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "session", auth_session_id_hash: "account" });
}

let now = Date.UTC(2026, 9, 25);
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

test("concurrent bookmarks and clicks share one lookup, keyed by application and encoded ID", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: managed })
    .mockResolvedValueOnce({ status: 200, body: quick })
    .mockResolvedValueOnce({ status: 200, body: { ...managed, application_id: "11", title: "Elsewhere" } });
  const [first, second, visit, other] = await Promise.all([load(), loadActivityLink("10", "0-123", "open"), loadActivityLink("10", "1-123"), loadActivityLink("11", "0-123")]);
  expect(first).toEqual({ title: "Harvest", description: "Pick berries", customId: "farm:1", banner: "https://cdn.discordapp.com/app-assets/10/57.png?size=512" });
  expect(second).toEqual(first);
  expect(await load()).toEqual(first);
  expect(visit).toEqual({ title: "Visit", banner: "https://cdn.discordapp.com/attachments-quick-links/10/123/farm-1.png" });
  expect(other?.title).toBe("Elsewhere");
  expect(service.request.mock.calls).toEqual([
    ["GET", "/applications/10/managed-links/123", null, undefined],
    ["GET", "/applications/10/quick-links/123", null, undefined],
    ["GET", "/applications/11/managed-links/123", null, undefined],
  ]);
});

test("invalid requests, disconnected clients and logged-out users make no lookups", async () => {
  for (const id of ["", "2-123", "1-12/3", "1-12?3", "0-", "0-123456789012345678901"]) {
    await loadActivityLink("10", id);
  }
  await loadActivityLink("10/other", "0-123");
  emit("CONNECTION_CLOSED", null);
  await load();
  emit("LOGOUT", null);
  emit("CONNECTION_OPEN", null);
  await load();
  expect(service.request).not.toHaveBeenCalled();
});

test.each([
  { application_id: "11" }, { application_id: 10 }, { link_id: "123" }, { link_id: "1-123" }, { link_id: "0-0123" },
  { title: "  " }, { title: 12 }, { title: "spoof\u202e" }, { custom_id: "a\u0000b" }, { custom_id: "x".repeat(65) },
])("rejects malformed or mismatched link data without retrying: %j", async (fields) => {
  service.request.mockResolvedValueOnce({ status: 200, body: { ...managed, ...fields } });
  expect(await load()).toBeUndefined();
  expect(await load()).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test.each([
  "../file", "123/../file", "123/%2e%2e/file", "123//file", "123\\file", "/file", "//host",
  "https://host/file", "user@host/file", "file?x=1", "file#x", "file\n",
])("never uses an unsafe quick banner or substitutes a managed asset: %j", async (asset_path) => {
  service.request.mockResolvedValueOnce({ status: 200, body: { ...quick, asset_path, asset_id: "57" } });
  expect(await loadActivityLink("10", "1-123")).toEqual({ title: "Visit" });
});

test("managed banners require a snowflake and never use a quick asset path", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { ...managed, asset_id: "18446744073709551616", asset_path: "safe.png" } });
  expect((await load())?.banner).toBeUndefined();
});

test("the 100-key budget counts parallel failures across reconnects, but verified cards can refresh", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: managed }).mockResolvedValue({ status: 503 });
  const links = Promise.all([load(), ...Array.from({ length: 101 }, (_, i) => loadActivityLink("10", `1-${i}`))]);
  await vi.advanceTimersByTimeAsync(20_000);
  await links;
  expect(service.request).toHaveBeenCalledTimes(100);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...quick, link_id: "1-101" } });
  expect((await loadActivityLink("10", "1-101", "open"))?.title).toBe("Visit");
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  ready();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...managed, title: "Fresh" } });
  expect(await loadActivityLink("10", "1-0")).toBeUndefined();
  expect(await loadActivityLink("10", "1-101")).toBeUndefined();
  expect((await load())?.title).toBe("Fresh");
  expect(service.request).toHaveBeenCalledTimes(102);
  emit("LOGOUT", null);
  ready();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...quick, link_id: "1-0" } });
  expect((await loadActivityLink("10", "1-0"))?.title).toBe("Visit");
});

test.each(["READY", "reconnect"])("%s invalidates an interrupted request without reissuing it", async (event) => {
  service.request.mockResolvedValue({ status: 200, body: managed });
  const pending = load();
  if (event === "READY") ready();
  else {
    emit("CONNECTION_CLOSED", null);
    emit("CONNECTION_OPEN", null);
  }
  expect(await pending).toBeUndefined();
  expect(await load()).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test.each(["logout", "reauth"])("a late result cannot replace a new session's card after %s", async (event) => {
  let finish!: (response: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce({ status: 200, body: { ...managed, title: "Fresh" } });
  const first = load();
  const second = load();
  if (event === "logout") {
    emit("LOGOUT", null);
    ready();
  } else emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  expect((await load())?.title).toBe("Fresh");
  finish({ status: 200, body: managed });
  expect(await Promise.all([first, second])).toEqual([undefined, undefined]);
  expect((await load())?.title).toBe("Fresh");
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("a click cannot reuse a settled promise across READY", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: managed });
  await load();
  const cached = load();
  ready();
  expect(await cached).toBeUndefined();
});
