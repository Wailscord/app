import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { getGuild } from "@/stores/guild";
import { loadServerProduct, loadServerShop, loadShopSummary, serverShopAllowed, serverShopFeatures, sortedProducts, type GuildProduct } from "./data";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, isMock: false, proxied: (url: string) => url }));

const guildId = G.lounge.id;
const enabled = "CREATOR_MONETIZABLE", products = "PRODUCTS_AVAILABLE_FOR_PURCHASE", roles = "ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE";
const restricted = "CREATOR_MONETIZABLE_RESTRICTED";
const settingsPath = `/guilds/${guildId}/role-subscriptions/settings`;
const listingsPath = `/guilds/${guildId}/products/listings`;
const restrictionsPath = `/guilds/${guildId}/creator-monetization/restrictions`;
const settings = { description: "Support the server", cover_image_asset: { id: "51", application_id: "52" },
  server_shop_tab_order: 2, store_page_guild_products_default_sort: 3 };
const product: GuildProduct = { id: "71", application_id: "52", guild_id: guildId, name: "Prints", description: "Art pack", published: true,
  price_tier: 500, price: { currency: "usd", amount: 499 }, published_at: "2026-09-01T10:00:00Z", image_asset: { id: "73" },
  role_id: G.lounge.role.Supporter, attachments_count: 1, attachments: [{ id: "72", filename: "art.png", size: 4048 }] };
const detailPath = `${listingsPath}/${product.id}`;
let controller: AbortController;
let replies: Map<string, unknown>;
const shop = () => loadServerShop(guildId, ME.id, controller.signal);
const detail = () => loadServerProduct(guildId, product.id, ME.id, controller.signal);
const allowed = () => serverShopAllowed(guildId, ME.id, controller.signal);
const paths = () => request.mock.calls.map(([method, path]) => `${method} ${path}`);
const features = (...features: string[]) => emit("GUILD_UPDATE", { id: guildId, features });
function tabs() {
  const guild = getGuild(guildId);
  if (!guild) throw new Error("Missing test guild");
  return serverShopFeatures(guild);
}
const myRoles = (...roles: string[]) => emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, roles });

function ready() {
  emit("READY", buildSnapshot(createState()));
  features(enabled, products);
}

beforeEach(() => {
  ready();
  controller = new AbortController();
  replies = new Map<string, unknown>([[settingsPath, settings], [listingsPath, { listings: [product] }], [detailPath, product], [restrictionsPath, { restrictions: [] }]]);
  request.mockReset().mockImplementation(async (method: string, path: string) => {
    if (method !== "GET" || !replies.has(path)) throw new Error(`Unexpected ${method} ${path}`);
    const reply = replies.get(path);
    return { status: 200, body: typeof reply === "function" ? await reply() : reply };
  });
});
afterEach(() => { emit("LOGOUT", {}); });

function hold(path: string) {
  let notify!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => { notify = resolve; });
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const body = replies.get(path);
  replies.set(path, async () => { notify(); await pending; return body; });
  return { started, release };
}

test("shop summaries count unique published items and use the earliest valid sale date without exposing the catalog", async () => {
  replies.set(listingsPath, { listings: [product, product, { ...product, id: "72", published_at: "bad" },
    { ...product, id: "73", published_at: "2022-08-03T00:00:00Z" }, { ...product, id: "74", draft: true, published_at: "2009-01-01" },
    { ...product, id: "75", guild_id: "8" }, { ...product, id: "76", published: false }] });
  expect(await loadShopSummary(guildId, ME.id, controller.signal)).toEqual({ settings, count: 3, since: 2022 });
  expect(paths()).toEqual([`GET ${settingsPath}`, `GET ${listingsPath}`]);
  replies.set(listingsPath, () => { throw new Error("offline"); });
  expect(await loadShopSummary(guildId, ME.id, controller.signal)).toEqual({ settings, count: 0 });
  request.mockClear();
  features(enabled, "COMMUNITY", roles);
  expect(await loadShopSummary(guildId, ME.id, controller.signal)).toEqual({ settings, count: 0 });
  expect(paths()).toEqual([`GET ${settingsPath}`]);
});

test("shop summaries never request products for invalid settings or after losing access", async () => {
  replies.set(settingsPath, { guild_id: "2" });
  await expect(loadShopSummary(guildId, ME.id, controller.signal)).rejects.toThrow("settings");
  replies.set(settingsPath, settings);
  const wait = hold(settingsPath);
  const summary = loadShopSummary(guildId, ME.id, controller.signal);
  await wait.started;
  emit("GUILD_DELETE", { id: guildId });
  wait.release();
  await expect(summary).rejects.toMatchObject({ name: "AbortError" });
  expect(paths()).toEqual([`GET ${settingsPath}`, `GET ${settingsPath}`]);
});

test("only monetizable guilds expose purchased categories and role tabs require shop support", () => {
  features(products, roles, "COMMUNITY");
  expect(tabs()).toEqual({ products: false, subscriptions: false });
  features("CREATOR_MONETIZABLE_PROVISIONAL", products, roles);
  expect(tabs()).toEqual({ products: true, subscriptions: false });
  features(enabled, products, roles, "COMMUNITY");
  expect(tabs()).toEqual({ products: true, subscriptions: true });
  features(enabled, roles, "GUILD_PRODUCTS");
  expect(tabs()).toEqual({ products: false, subscriptions: true });
  features(enabled, products, roles, "COMMUNITY", "CREATOR_MONETIZABLE_DISABLED");
  expect(tabs()).toEqual({ products: false, subscriptions: false });
});

test("closed role sales retain the tab only for current subscribers with role subscriptions enabled", async () => {
  features(enabled, "COMMUNITY", "ROLE_SUBSCRIPTIONS_ENABLED");
  const role = { ...G.lounge.roles[0], id: "201", tags: { subscription_listing_id: "202" } };
  emit("GUILD_ROLE_CREATE", { guild_id: guildId, role });
  myRoles();
  expect(tabs().subscriptions).toBe(false);
  myRoles(role.id);
  expect(tabs().subscriptions).toBe(true);
  const wait = hold(settingsPath);
  const pending = shop();
  await wait.started;
  myRoles();
  wait.release();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  features(enabled, "COMMUNITY");
  myRoles(role.id);
  expect(tabs().subscriptions).toBe(false);
});

test("ineligible accounts, disabled shops, guests and content barriers issue no requests, including restrictions", async () => {
  features(enabled, products, restricted);
  expect(await serverShopAllowed(guildId, "123", controller.signal)).toBe(false);
  expect(await serverShopAllowed("404", ME.id, controller.signal)).toBe(false);
  await expect(loadServerShop(guildId, "123", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  features(enabled, restricted, "COMMUNITY");
  expect(await allowed()).toBe(false);
  features(enabled, products, restricted, "CREATOR_MONETIZABLE_DISABLED");
  await expect(shop()).rejects.toMatchObject({ name: "NotAllowedError" });
  features(enabled, products, restricted);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, flags: 16 });
  expect(await allowed()).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, flags: 0 });
  emit("GUILD_UPDATE", { id: guildId, joined_at: null });
  expect(await allowed()).toBe(false);
  emit("GUILD_UPDATE", { id: guildId, joined_at: G.lounge.joinedAt, geo_restricted: true });
  expect(await allowed()).toBe(false);
  emit("GUILD_UPDATE", { id: guildId, geo_restricted: false, nsfw_level: 1 });
  expect(await allowed()).toBe(false);
  emit("GUILD_DELETE", { id: guildId, unavailable: true });
  expect(await allowed()).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

test("new purchases blocked, malformed restrictions and failed checks all fail closed", async () => {
  features(enabled, products, restricted);
  for (const body of [null, {}, { restrictions: "NEW_PURCHASES_DISABLED" }, { restrictions: [false] },
    { restrictions: ["NEW_PURCHASES_DISABLED"] }, { restrictions: [""] }]) {
    replies.set(restrictionsPath, body);
    expect(await allowed()).toBe(false);
    await expect(shop()).rejects.toMatchObject({ name: "NotAllowedError" });
    await expect(detail()).rejects.toMatchObject({ name: "NotAllowedError" });
  }
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  expect(await allowed()).toBe(false);
  request.mockRejectedValueOnce(new Error("Offline"));
  await expect(shop()).rejects.toMatchObject({ name: "NotAllowedError" });
  expect(new Set(paths())).toEqual(new Set([`GET ${restrictionsPath}`]));
});

test("no catalog reads precede restriction approval; settings-only restrictions allow browsing", async () => {
  features(enabled, products, restricted);
  replies.set(restrictionsPath, { restrictions: ["SETTINGS_READ_ONLY"] });
  const wait = hold(restrictionsPath);
  const pending = shop();
  await wait.started;
  expect(paths()).toEqual([`GET ${restrictionsPath}`]);
  wait.release();
  expect(await pending).toEqual({ settings, products: [product] });
  expect(paths()).toEqual([`GET ${restrictionsPath}`, `GET ${settingsPath}`, `GET ${listingsPath}`]);
  replies.set(restrictionsPath, { restrictions: ["NEW_PURCHASES_DISABLED"] });
  await expect(detail()).rejects.toMatchObject({ name: "NotAllowedError" });
});

test("subscriptions-only shops read settings but never request products or billing", async () => {
  features(enabled, "GUILD_PRODUCTS", roles);
  expect(await allowed()).toBe(true);
  expect(await shop()).toEqual({ settings, products: [] });
  features(enabled, "GUILD_PRODUCTS", roles, restricted);
  await expect(detail()).rejects.toMatchObject({ name: "NotAllowedError" });
  expect(paths()).toEqual([`GET ${settingsPath}`]);
});

test("only unique published listings scoped to this guild survive, with server-provided ownership and file metadata", async () => {
  const owned = { ...product, id: "81", has_entitlement: true, price: null };
  const invalid = [{ published: false }, { draft: true }, { deleted: true }, { soft_deleted: true }, { deleted_at: "2026-07-14" }, { available: false },
    { guild_id: "404" }, { application_id: "../52" }, { role_id: 456 }, { image_asset: { id: "../bad" } }, { has_entitlement: "false" },
    { attachments: [{ id: "..", filename: "x" }] }, { price: { currency: "bad-currency", amount: 555 } }, { name: null }];
  replies.set(listingsPath, { listings: [null, product, { ...product, has_entitlement: true }, owned,
    ...invalid.map((fields, i) => ({ ...product, id: String(100 + i), ...fields })),
    ...[1, "", "0", "0081", "../../other", "18446744073709551616"].map((id) => ({ ...product, id }))] });
  const result = await shop();
  expect(result.products).toEqual([product, owned]);
  expect(paths()).toEqual([`GET ${settingsPath}`, `GET ${listingsPath}`]);
});

test("malformed catalog envelopes and catalog API errors are not mistaken for an empty shop", async () => {
  replies.set(listingsPath, [product]);
  await expect(shop()).rejects.toThrow(/listings/);
  replies.set(listingsPath, { listings: [] });
  replies.set(settingsPath, { guild_id: "42" });
  await expect(shop()).rejects.toThrow(/settings/);
  request.mockResolvedValueOnce({ status: 500, body: { message: "Shop error" } });
  await expect(shop()).rejects.toMatchObject({ status: 500 });
});

test("detail reads require a fresh published product for this guild and exact ID, never a link-derived entitlement", async () => {
  await expect(loadServerProduct(guildId, "../73", ME.id, controller.signal)).rejects.toMatchObject({ name: "NotAllowedError" });
  expect(request).not.toHaveBeenCalled();
  expect(await detail()).toEqual(product);
  for (const fields of [{ id: "41" }, { published: false }, { guild_id: "51" }, { has_entitlement: 1 }, { soft_deleted: true }]) {
    replies.set(detailPath, { ...product, ...fields });
    await expect(detail()).rejects.toMatchObject({ name: "NotAllowedError" });
  }
  replies.set(detailPath, { ...product, has_entitlement: true });
  expect((await detail()).has_entitlement).toBe(true);
  expect(new Set(paths())).toEqual(new Set([`GET ${detailPath}`]));
});

test.each(["READY", "LOGOUT", "leave", "geo", "restrictions", "products", "abort"])("discard catalog reads after %s", async (change) => {
  const wait = hold(listingsPath);
  const pending = shop();
  await wait.started;
  switch (change) {
    case "READY": ready(); break;
    case "LOGOUT": emit("LOGOUT", {}); break;
    case "leave": emit("GUILD_DELETE", { id: guildId }); break;
    case "geo": emit("GUILD_UPDATE", { id: guildId, geo_restricted: true }); break;
    case "restrictions": features(enabled, products, restricted); break;
    case "products": features(enabled, "COMMUNITY", roles); break;
    case "abort": controller.abort(); break;
  }
  wait.release();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

test("replacement READY invalidates pending sidebar checks and cannot authorize a catalog in the new session", async () => {
  features(enabled, products, restricted);
  const wait = hold(restrictionsPath);
  const sidebar = allowed(), pending = shop();
  await wait.started;
  ready();
  features(enabled, products, restricted);
  wait.release();
  expect(await sidebar).toBe(false);
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(paths()).toEqual([`GET ${restrictionsPath}`, `GET ${restrictionsPath}`]);
});

test("a detail response cannot confer ownership after access was revoked", async () => {
  replies.set(detailPath, { ...product, has_entitlement: true });
  const wait = hold(detailPath);
  const pending = detail();
  await wait.started;
  features(enabled, products, restricted);
  wait.release();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

test("name, price tier and publication sorts are stable and never change the catalog order", () => {
  const a = { ...product, id: "1", name: "zebra", price_tier: 300, published_at: "2026-10-08" };
  const b = { ...product, id: "2", name: "apple", price_tier: 100, published_at: "2026-10-01" };
  const c = { ...product, id: "3", name: "Apple", price_tier: 300, published_at: "2026-10-05" };
  const d = { ...product, id: "4", name: "Banana", price_tier: 200, published_at: null };
  const rows = [a, b, c, d];
  expect(sortedProducts(rows, 1)).toEqual([b, c, d, a]);
  expect(sortedProducts(rows, 2)).toEqual([b, d, a, c]);
  expect(sortedProducts(rows, 3)).toEqual([a, c, d, b]);
  expect(sortedProducts(rows, 4)).toEqual([a, c, b, d]);
  expect(rows).toEqual([a, b, c, d]);
});
