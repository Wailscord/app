import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadApplication } from "@/stores/applications";
import { emit } from "@/stores/dispatcher";
import { storefrontApp } from "./listings";
import { directoryProducts, nextGrantChange, productStateAt, sameStoreProduct } from "./storeData";
import { previewPlan, storePreview } from "./storePreviews";
import { directoryAccess } from "./usePublicApp";

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
const account = { id: "20", username: "Garden", discriminator: "0", avatar: null };
const listing = (id: string, type: number, application_id = "100", flags = type === 5 ? 260 : 4) => ({
  id: `1${id}`, published: true, sku: { id, application_id, name: "Ferns", flags, type, price: { currency: "usd", amount: 499 } },
});
const group = (ids: string[], flags = 256, id = "40") => ({
  id, published: true, sku: { id, application_id: "100", type: 6, flags, bundled_sku_ids: ids },
});
const plan = (sku_id: string, price = 199) => ({ sku_id, id: `8${sku_id}`, price, currency: "usd", interval_count: 1, interval: 1 });
function ready() { emit("READY", { user: account, guilds: [], session_id: "s", auth_session_id_hash: "hash" }); }
const ok = (body: unknown) => ({ status: 200, body });
beforeEach(ready);
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("a directory page checks partial cards in batches without approving missing, unrelated or mature records", async () => {
  const ids = Array.from({ length: 51 }, (_, i) => String(i + 1));
  const safe = { name: "Garden", id: "1" };
  native.request.mockResolvedValueOnce(ok([safe, { ...safe, id: "2", content_classification: { discord_classifications: 8 } },
    { ...safe, id: "70" }])).mockResolvedValueOnce(ok([{ ...safe, id: "51" }]));
  expect(await directoryAccess.load(ids)).toEqual(new Set(["1", "51"]));
  expect(native.request.mock.calls.map(([, path, query]) => [path, query.application_ids])).toEqual([
    ["/applications/public", ids.slice(0, 50)], ["/applications/public", ["51"]],
  ]);
});

test("a restricted storefront needs affirmative access even when one app record omits the classification", async () => {
  const app = { id: "100", name: "Garden", storefront_available: true };
  const adult = { ...app, content_classification: { developer_age_restricted: true } };
  native.request.mockResolvedValueOnce(ok(adult)).mockResolvedValueOnce(ok([adult])).mockResolvedValue(ok(app));
  await expect(storefrontApp(app.id)).rejects.toThrow(/no longer available/);
  await loadApplication(app.id);
  emit("USER_UPDATE", { id: account.id, nsfw_allowed: false });
  await expect(storefrontApp(app.id)).rejects.toThrow(/no longer available/);
  emit("USER_UPDATE", { id: account.id, nsfw_allowed: true });
  await expect(storefrontApp(app.id)).resolves.toEqual(app);
});

test("shared links load only public matching listings and the requested plan, not subscriptions, entitlements or payment data", async () => {
  emit("USER_UPDATE", { id: account.id, nsfw_allowed: true });
  const item = listing("10", 2), adult = listing("11", 2), swapped = listing("12", 2), tier = listing("13", 5);
  const restricted = { ...adult, sku: { ...adult.sku, show_age_gate: true } };
  const layout = { otps: [item, restricted, swapped], subscriptions: [tier] };
  const rows = [item, restricted, listing("12", 2, "999"), tier, group(["13"])];
  native.request.mockResolvedValueOnce(ok(layout)).mockResolvedValueOnce(ok(rows));
  const [a, b] = await Promise.all([storePreview.load("100", false), storePreview.load("100", false)]);
  expect(a).toBe(b);
  expect(a?.items.map((row) => row.sku.id)).toEqual(["10"]);
  expect(a?.plans.map((row) => row.sku.id)).toEqual(["13"]);
  native.request.mockResolvedValueOnce(ok([plan("10", 1), { ...plan("13"), prices: { 0: { country_prices: { prices: [{ currency: "eur", amount: 249 }] } } } }]));
  expect(await previewPlan.load("13")).toMatchObject({ price: 249, sku_id: "13", currency: "eur" });
  expect(native.request.mock.calls.map(([method, path]) => [method, path])).toEqual([
    ["GET", "/applications/100/store-layout"], ["GET", "/store/published-listings/skus"],
    ["GET", "/store/published-listings/skus/13/subscription-plans"],
  ]);
  native.request.mockResolvedValueOnce(ok(layout)).mockResolvedValueOnce(ok(rows));
  expect((await storePreview.load("100", true))?.items.map((row) => row.sku.id)).toEqual(["10", "11"]);
});

test("a changed listing, app, name, plan, billing cadence or price cannot continue a requested checkout", async () => {
  const tier = listing("16", 5);
  native.request.mockResolvedValueOnce(ok({ subscriptions: [tier], otps: [] })).mockResolvedValueOnce(ok([tier, group(["16"])]))
    .mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok([plan("16")]));
  const row = (await directoryProducts("100", account.id)).plans[0];
  const selected = row.plan;
  if (!selected) throw new Error("Missing test plan");
  expect(sameStoreProduct(row, structuredClone(row))).toBe(true);
  for (const change of [{ listingId: "44" }, { sku: { ...row.sku, application_id: "101" } }, { title: "Premium" },
    { plan: { ...selected, id: "19" } }, { plan: { ...selected, interval_count: 2 } }, { plan: { ...selected, price: 300 } },
    { plan: { ...selected, currency: "eur" } }, { plan: undefined }, { group: undefined }]) {
    expect(sameStoreProduct({ ...row, ...change }, row)).toBe(false);
  }
});

test("only displays published products belonging to this app, matching plans and the current user's active durable entitlement", async () => {
  const otps = [listing("10", 2), listing("11", 2), listing("12", 3), listing("13", 2), listing("14", 2, "999"), listing("15", 2)];
  const subscriptions = [listing("16", 5), listing("17", 5)];
  const entitlement = { application_id: "100", user_id: account.id };
  native.request.mockResolvedValueOnce(ok({ otps, subscriptions }))
    .mockResolvedValueOnce(ok([...otps.slice(0, 3), listing("13", 2, "999"), listing("14", 2), ...subscriptions, group(["16", "17"])]))
    .mockResolvedValueOnce(ok([{ ...entitlement, sku_id: "10" }, { ...entitlement, sku_id: "11", ends_at: "2001-01-01" },
      { ...entitlement, sku_id: "11", user_id: "30" }, { ...entitlement, sku_id: "11", type: 4 },
      { ...entitlement, sku_id: "11", type: 6 }, { ...entitlement, sku_id: "12" }]))
    .mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok([plan("16", 99)])).mockResolvedValueOnce(ok([plan("16", 999)]));
  const { items, plans } = await directoryProducts("100", account.id);
  expect(items.map((row) => [row.sku.id, row.state])).toEqual([["10", "acquired"], ["11", "available"], ["12", "available"]]);
  expect(plans.map((row) => [row.sku.id, row.state])).toEqual([["17", "unavailable"], ["16", "available"]]);
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("hidden, unpublished, ambiguous or swapped products cannot authorize a store handoff", async () => {
  const otps = [listing("11", 2), listing("12", 3), listing("13", 2), listing("14", 2), listing("15", 2, "100", 0)];
  const subscriptions = [listing("16", 5), listing("17", 5), listing("18", 5)];
  native.request.mockResolvedValueOnce(ok({ otps, subscriptions }))
    .mockResolvedValueOnce(ok([{ ...otps[0], published: false }, { ...otps[1], id: "912" }, listing("13", 3),
      { ...otps[3], sku: { ...otps[3].sku, price: { amount: -1, currency: "usd" } } }, otps[4], ...subscriptions,
      group(["16"]), group(["16", "17"], 128, "41")]))
    .mockResolvedValueOnce(ok([]));
  const catalog = await directoryProducts("100", account.id);
  expect(catalog.plans).toEqual([]);
  expect(catalog.items.map((row) => [row.sku.id, row.state])).toEqual([["15", "unavailable"]]);
  expect(native.request.mock.calls.some(([, path]) => path.endsWith("/subscription-plans"))).toBe(false);
});

test("personal renewals follow the same group, localized price order and account, never guild subscriptions", async () => {
  const subscriptions = [listing("20", 5), listing("21", 5), listing("22", 5), listing("23", 5, "100", 132)];
  const end = "2030-01-03T00:00:00Z";
  const active = { user_id: account.id, type: 3, status: 1, items: [{ plan_id: "820" }], current_period_end: end,
    renewal_mutations: { items: [{ plan_id: "821" }, { plan_id: "822" }] } };
  native.request.mockResolvedValueOnce(ok({ otps: [], subscriptions }))
    .mockResolvedValueOnce(ok([...subscriptions, group(["20", "21"]), group(["22"], 256, "42"), group(["23"], 128, "43")]))
    .mockResolvedValueOnce(ok([]))
    .mockResolvedValueOnce(ok([active, { ...active, items: [{ plan_id: "823" }] },
      { ...active, user_id: "30", items: [{ plan_id: "822" }] }, { ...active, status: 4, items: [{ plan_id: "822" }] }]))
    .mockResolvedValueOnce(ok([{ ...plan("20", 50), prices: { 0: { country_prices: { prices: [{ currency: "eur", amount: 799 }] } } } }]))
    .mockResolvedValueOnce(ok([plan("21", 599)])).mockResolvedValueOnce(ok([plan("22", 299)])).mockResolvedValueOnce(ok([plan("23", 399)]));
  const { plans } = await directoryProducts("100", account.id);
  expect(plans.map((row) => [row.scope, row.sku.id, row.state])).toEqual([
    ["user", "22", "available"], ["guild", "23", "available"], ["user", "21", "upcoming"], ["user", "20", "current"],
  ]);
  expect(plans[3]).toMatchObject({ changeAt: Date.parse(end), plan: { price: 799, currency: "eur" } });
  expect(plans[2].changeAt).toBe(Date.parse(end));
});

test("a second published plan can be current or upcoming, but an unrelated guild's metadata never claims a personal tier", async () => {
  const subscriptions = [listing("20", 5), listing("21", 5), listing("22", 5)];
  const active = { user_id: account.id, type: 3, status: 1, items: [{ plan_id: "920" }], current_period_end: "2031-02-02T00:00:00Z",
    renewal_mutations: { items: [{ plan_id: "921" }] } };
  native.request.mockResolvedValueOnce(ok({ otps: [], subscriptions }))
    .mockResolvedValueOnce(ok([...subscriptions, group(["20", "21"]), group(["22"], 256, "42")]))
    .mockResolvedValueOnce(ok([]))
    .mockResolvedValueOnce(ok([{ ...active, items: [{ plan_id: "822" }], metadata: { application_subscription_guild_id: "55" } }, active]))
    .mockResolvedValueOnce(ok([plan("20"), { ...plan("20", 699), id: "920" }]))
    .mockResolvedValueOnce(ok([plan("21"), { ...plan("21", 899), id: "921" }])).mockResolvedValueOnce(ok([plan("22")]));
  const { plans } = await directoryProducts("100", account.id);
  expect(plans.map(({ plan, state }) => [plan?.id, plan?.price, state])).toEqual([
    ["822", 199, "available"], ["920", 699, "current"], ["921", 899, "upcoming"],
  ]);
});

test("only active personal grants count, and a free consumable remains repeatable without querying billing", async () => {
  const otps = [listing("10", 2), listing("11", 2), listing("12", 2), listing("13", 3)];
  otps[3].sku.price.amount = 0;
  const grant = { application_id: "100", user_id: account.id };
  native.request.mockResolvedValueOnce(ok({ otps, subscriptions: [] })).mockResolvedValueOnce(ok(otps))
    .mockResolvedValueOnce(ok([{ ...grant, sku_id: "10", guild_id: "2" }, { ...grant, sku_id: "11", deleted: true },
      { ...grant, sku_id: "12", consumed: true }, { ...grant, sku_id: "13" }]));
  const { items } = await directoryProducts("100", account.id);
  expect(items.map((row) => row.state)).toEqual(["available", "available", "available", "available"]);
  expect(native.request.mock.calls.some(([, path]) => path.includes("/billing/"))).toBe(false);
});

test("durable access follows overlapping and future grants without enabling an unavailable item", async () => {
  const now = Date.now();
  const stamp = (offset: number) => new Date(now + offset * 60_000).toISOString();
  const otps = [listing("10", 2), listing("11", 2, "100", 0), listing("12", 3)];
  const grant = { sku_id: "10", application_id: "100", user_id: account.id, starts_at: stamp(1), ends_at: stamp(3) };
  native.request.mockResolvedValueOnce(ok({ otps, subscriptions: [] })).mockResolvedValueOnce(ok(otps))
    .mockResolvedValueOnce(ok([grant, { ...grant, starts_at: stamp(2), ends_at: stamp(4) }, { ...grant, starts_at: stamp(5), ends_at: null },
      { ...grant, starts_at: stamp(4), ends_at: stamp(5), type: 4 }, { ...grant, starts_at: stamp(4), ends_at: stamp(5), guild_id: "80" },
      { ...grant, starts_at: stamp(4), ends_at: stamp(5), user_id: "80" }, { ...grant, starts_at: "invalid", ends_at: null },
      { ...grant, sku_id: "11", starts_at: null }, { ...grant, sku_id: "12" }]));
  const { items: [item, locked, consumable] } = await directoryProducts("100", account.id);
  const state = (minute: number) => productStateAt(item, Date.parse(stamp(minute)));
  expect([0, 1, 2, 3, 4, 5].map(state)).toEqual(["available", "acquired", "acquired", "acquired", "available", "acquired"]);
  expect(nextGrantChange(item.ownership, now)).toBe(Date.parse(stamp(1)));
  expect(nextGrantChange(item.ownership, Date.parse(stamp(3)))).toBe(Date.parse(stamp(4)));
  expect(nextGrantChange(item.ownership, Date.parse(stamp(5)))).toBe(Infinity);
  expect(locked.state).toBe("acquired");
  expect(productStateAt(locked, Date.parse(stamp(3)))).toBe("unavailable");
  expect(productStateAt(consumable, Date.parse(stamp(1)))).toBe("available");
  expect(native.request).toHaveBeenCalledTimes(3);
});

test("a replaced account cannot request plans or open details with stale ownership", async () => {
  const sku = listing("123", 5);
  native.request.mockResolvedValueOnce(ok({ subscriptions: [sku], otps: [] })).mockResolvedValueOnce(ok([sku, group(["123"])])).mockResolvedValueOnce(ok([]));
  const result = directoryProducts("100", account.id);
  ready();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.some(([, path]) => path.endsWith("/subscription-plans"))).toBe(false);
});
