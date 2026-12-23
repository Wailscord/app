import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { select } from "@/stores/selected";
import { invalidateProductPreview, loadShopPreview } from "./embeds";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, isMock: false, proxied: (url: string) => url }));
const guildId = G.lounge.id;
const item = { id: "77", application_id: "8", guild_id: guildId, name: "Prints", description: "Two backgrounds", published: true,
  price_tier: 3, price: { currency: "usd", amount: 499 }, published_at: "2025-08-03T00:00:00Z", attachments_count: 2 };
const path = `/guilds/${guildId}/products/listings`;
const settingsPath = `/guilds/${guildId}/role-subscriptions/settings`;
const result = (p: string) => ({ status: 200, body: p === settingsPath ? { description: "Welcome" } :
  p === path ? { listings: [item] } : { ...item, id: p.split("/").at(-1) } });
function hold() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
let now = Date.UTC(2030, 0, 1);
beforeEach(() => {
  vi.useFakeTimers({ now: now += 10_000 });
  emit("READY", buildSnapshot(createState()));
  select(guildId, null);
  request.mockReset().mockImplementation(async (_method: string, p: string) => result(p));
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test("deduplicates joined shops even outside the selected server, but never resolves products there", async () => {
  select(null, null);
  expect(await loadShopPreview(guildId, item.id)).toBeNull();
  expect(await loadShopPreview("2")).toBeNull();
  const [a, b] = await Promise.all([loadShopPreview(guildId), loadShopPreview(guildId)]);
  expect(a).toEqual({ settings: { description: "Welcome" }, count: 1, since: 2025 });
  expect(b).toBe(a);
  expect(request.mock.calls.map(([method, p]) => [method, p])).toEqual([["GET", settingsPath], ["GET", path]]);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, flags: 16 });
  expect(await loadShopPreview(guildId)).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

test("detail comes from its own endpoint, shares the result until purchase, then refreshes ownership", async () => {
  const [a, b] = await Promise.all([loadShopPreview(guildId, item.id), loadShopPreview(guildId, item.id)]);
  expect(a).toEqual(item);
  expect(b).toBe(a);
  expect(request.mock.calls.map(([method, p]) => [method, p])).toEqual([["GET", `${path}/${item.id}`]]);
  request.mockResolvedValueOnce({ status: 200, body: { ...item, has_entitlement: true } });
  invalidateProductPreview(guildId, item.id);
  expect(await loadShopPreview(guildId, item.id)).toMatchObject({ has_entitlement: true });
  request.mockResolvedValueOnce({ status: 200, body: { ...item, id: "78", published: false } });
  expect(await loadShopPreview(guildId, "78")).toBeNull();
  expect(await loadShopPreview(guildId, "78")).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
});

test("the queue limits inflight reads and cancels pending and queued results on account change", async () => {
  const held = hold();
  request.mockImplementation(async (_method: string, p: string) => { await held.promise; return result(p); });
  const reads = Array.from({ length: 8 }, (_, i) => loadShopPreview(guildId, String(i + 1)));
  await vi.advanceTimersByTimeAsync(0);
  expect(request).toHaveBeenCalledTimes(5);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  held.resolve();
  expect(await Promise.all(reads)).toEqual(Array(8).fill(null));
  expect(request).toHaveBeenCalledTimes(5);
  expect(await loadShopPreview(guildId, "1")).toMatchObject({ id: "1" });
  expect(request).toHaveBeenCalledTimes(6);
});

test("ten GETs per two seconds, with a fresh selected-guild check at dequeue", async () => {
  const reads = Array.from({ length: 11 }, (_, i) => loadShopPreview(guildId, String(i + 1)));
  await vi.advanceTimersByTimeAsync(1999);
  expect(request).toHaveBeenCalledTimes(10);
  select(null, null);
  await vi.advanceTimersByTimeAsync(1);
  const results = await Promise.all(reads);
  expect(results[9]).toMatchObject({ id: "10" });
  expect(results[10]).toBeNull();
  expect(request).toHaveBeenCalledTimes(10);
  select(guildId, null);
  expect(await loadShopPreview(guildId, "11")).toMatchObject({ id: "11" });
});

test("a reconnect discards a pending summary, and settings are reread before any subsequent catalog", async () => {
  const wait = hold();
  request.mockImplementationOnce(async () => { await wait.promise; return result(settingsPath); });
  const previous = loadShopPreview(guildId);
  await vi.advanceTimersByTimeAsync(0);
  emit("CONNECTION_CLOSED", {});
  wait.resolve();
  expect(await previous).toBeNull();
  expect(await loadShopPreview(guildId)).toBeNull();
  emit("CONNECTION_OPEN", {});
  expect(await loadShopPreview(guildId)).toMatchObject({ count: 1 });
  expect(request.mock.calls.map(([, p]) => p)).toEqual([settingsPath, settingsPath, path]);
});
