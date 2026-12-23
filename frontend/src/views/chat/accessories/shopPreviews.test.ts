import { setImmediate } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GameShopLink } from "@/markdown/gameShopLinks";
import { queueCodedLink } from "@/stores/codedLinks";
import { emit } from "@/stores/dispatcher";
import { loadCommerceListing, loadStorefront, useCommerceStore } from "@/views/gameProfile/commerce/store";
import { shopPreviewKey, useShopPreviews, watchShopApplication, watchShopPreview } from "./shopPreviews";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const app = "100", guild = "200", sku = "300";
const single = { applicationId: app, skuIds: [sku] };
const grid = { guildId: guild, skuIds: [sku, "301"] };
const visible = () => true;
const paths = () => service.request.mock.calls.map(([, path]) => path);
const listing = (id: string, name = "Lantern") => ({ id: "500", sku: { id, name, application_id: app, flags: 4 }, published: true });
const catalog = { id: "201", title: "Moon", application_id: app, pages: [{ sku_ids: grid.skuIds }], assets: [], store_listings: [listing(sku), listing("301")] };
const entries = () => useShopPreviews.getState().entries;
const watch = (link: GameShopLink, current = visible) => watchShopPreview(link, app, current);
const preview = (link: GameShopLink) => entries().get(shopPreviewKey(link, app));
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Uninitialized request"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
let clock = 0;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: clock += 100_000 });
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "gateway", auth_session_id_hash: "account" });
  useCommerceStore.getState().config = { state: "success", value: { storefronts: [{ application_id: app, guild_id: guild }] } };
  service.request.mockReset().mockImplementation(async (_method: string, path: string) => {
    if (path === "/applications/public") return { status: 200, body: [{ id: app, flags: 1 << 10, name: "Moon" }] };
    if (path.endsWith("/application-storefront")) return { status: 200, body: catalog };
    if (path.endsWith("/entitlements")) return { status: 200, body: [] };
    if (path.includes("/skus/")) return { status: 200, body: { store_listing: listing(path.slice(path.lastIndexOf("/") + 1)) } };
    throw new Error(`Unexpected preview request ${path}`);
  });
  watchShopApplication(app, visible);
  watchShopApplication(app, visible);
  await setImmediate();
  expect(paths()).toEqual(["/applications/public"]);
  service.request.mockClear();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
});

test("single cards fetch only a scoped SKU, while grids coalesce by scope without fetching entitlements", async () => {
  const guildSKU = { guildId: guild, skuIds: [sku] };
  const appGrid = { applicationId: app, skuIds: grid.skuIds };
  watch(single);
  watch(guildSKU);
  watch(grid);
  watch(appGrid);
  watch({ ...grid, skuIds: ["301", sku, "303"] });
  await setImmediate();
  expect(paths()).toEqual([
    `/partner-sdk/applications/${app}/storefront/skus/${sku}`, `/partner-sdk/guilds/${guild}/application-storefront/skus/${sku}`,
    `/partner-sdk/guilds/${guild}/application-storefront`, `/partner-sdk/applications/${app}/application-storefront`,
  ]);
  expect(preview(single)?.listing?.sku.name).toBe("Lantern");
  expect(preview(guildSKU)?.listing?.sku.id).toBe(sku);
  expect(preview(grid)?.storefront?.title).toBe("Moon");
  expect(preview(appGrid)?.storefront?.store_listings?.[1].sku.id).toBe("301");
  expect(useCommerceStore.getState().storefronts.size).toBe(0);
  expect(useCommerceStore.getState().listings.size).toBe(0);
  watch(grid);
  watch(single);
  await setImmediate();
  expect(paths()).toHaveLength(4);
});

test("a hidden, invalid, foreign or unpublished listing never becomes a card", async () => {
  watch({ ...single, skuIds: ["../5"] });
  watch({ ...grid, guildId: "999" });
  watch({ ...single, applicationId: "456" });
  watch(single, () => false);
  watch(single)?.();
  await setImmediate();
  expect(paths()).toEqual([]);
  for (const [index, item] of [listing("777"), { ...listing(sku), published: false }, { ...listing(sku), sku: { ...listing(sku).sku, application_id: "456" } }].entries()) {
    const link = { ...single, skuIds: [String(300 + index)] };
    service.request.mockResolvedValueOnce({ status: 200, body: { store_listing: { ...item, sku: { ...item.sku, id: index === 0 ? "777" : link.skuIds[0] } } } });
    watch(link);
    await setImmediate();
    expect(preview(link)?.listing).toBeUndefined();
    watch(link);
  }
  await setImmediate();
  expect(paths()).toHaveLength(3);
});

test("a second visible card keeps a lookup alive but closing the last one discards late results", async () => {
  const first = watch(single);
  watch(single);
  first?.();
  await setImmediate();
  expect(preview(single)?.listing?.sku.id).toBe(sku);
  const response = deferred<unknown>();
  service.request.mockReturnValueOnce(response.promise);
  const stop = watch(grid);
  await setImmediate();
  stop?.();
  response.resolve({ status: 200, body: catalog });
  await setImmediate();
  expect(entries().has(shopPreviewKey(grid, app))).toBe(false);
});

test.each(["unreadable", "removed", "login", "disconnected"])("a late listing is discarded after %s", async (reason) => {
  const response = deferred<unknown>();
  service.request.mockReturnValueOnce(response.promise);
  let readable = true;
  watch(single, () => readable);
  await setImmediate();
  expect(paths()).toHaveLength(1);
  if (reason === "unreadable") readable = false;
  if (reason === "removed") useCommerceStore.getState().config = { state: "success", value: { storefronts: [] } };
  if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  if (reason === "disconnected") emit("CONNECTION_CLOSED", null);
  response.resolve({ status: 200, body: { store_listing: listing(sku) } });
  await setImmediate();
  expect(entries().size).toBe(0);
});

test("other coded links and SKU cards share five slots and ten starts per two seconds, manual reads do not wait", async () => {
  const gate = deferred<void>();
  const other = Array.from({ length: 5 }, () => queueCodedLink(new AbortController().signal, () => gate.promise));
  let valid = true;
  const hidden = watch(single, () => valid);
  for (let i = 0; i < 6; i++) watch({ ...single, skuIds: [String(400 + i)] });
  await setImmediate();
  expect(paths()).toEqual([]);
  valid = false;
  hidden?.();
  await loadStorefront(app);
  await loadCommerceListing(app, sku);
  expect(paths()).toEqual([`/partner-sdk/applications/${app}/application-storefront`, `/users/@me/applications/${app}/entitlements`, `/partner-sdk/applications/${app}/storefront/skus/${sku}`]);
  service.request.mockClear();
  gate.resolve();
  await Promise.all(other);
  await setImmediate();
  expect(paths()).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(1999);
  expect(paths()).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(1);
  expect(paths().map((p) => p.split("/").at(-1))).toEqual(["400", "401", "402", "403", "404", "405"]);
});

test("a late preview cannot replace the price or product selected by an interactive purchase", async () => {
  const response = deferred<unknown>();
  service.request.mockReturnValueOnce(response.promise);
  watch(single);
  await setImmediate();
  const fresh = await loadCommerceListing(app, sku);
  response.resolve({ status: 200, body: { store_listing: listing(sku, "Old name") } });
  await setImmediate();
  expect(useCommerceStore.getState().listings.get(sku)).toBe(fresh);
  expect(fresh.sku.name).toBe("Lantern");
});
