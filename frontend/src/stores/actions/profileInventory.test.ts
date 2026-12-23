import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "../dispatcher";
import { privatePanelSession } from "./privatePanelSession";
import { canWearPremium, fetchOwnedWearables, fetchWearables } from "./profileInventory";
import { Kind, type ShopProduct } from "./shop";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const now = "2026-03-01T12:00:00Z";
const tomorrow = "2026-03-02T12:00:00Z";
const purchases = "/users/@me/collectibles-purchases";
const categories = "/collectibles-categories/v2";

function ready(session = "desktop") {
  emit("READY", { user: ME, session_id: session, auth_session_id_hash: "account", guilds: [] });
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(now));
  ready();
  service.request.mockReset();
});
afterEach(() => {
  emit("LOGOUT", {});
  vi.restoreAllMocks();
});

function panel(rows: unknown, products: ShopProduct[] = []) {
  service.request.mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === purchases) return { status: 200, body: rows };
    if (method === "GET" && path === categories) return { status: 200, body: { categories: [{ sku_id: "10", name: "Drop", products }] } };
    throw new Error("Unexpected inventory request");
  });
  return privatePanelSession(() => true);
}

function product(sku_id: string, type: number, name: string) {
  return { sku_id, type, name, items: [{ sku_id, type }] };
}

test("only the purchased variant is owned; expired and catalog-only items remain previews in shop order", async () => {
  const blue = product("21", Kind.decoration, "Blue"), red = product("22", Kind.decoration, "Red");
  const family = { type: Kind.variants, sku_id: "22", name: "Star", variants: [blue, red] };
  const moon = { ...product("23", Kind.decoration, "Moon"), premium_type: 2 };
  const sun = product("24", Kind.decoration, "Sun");
  const session = panel([
    { ...family, purchase_type: 7 }, { ...moon, purchase_type: 1, expires_at: now },
    { ...sun, purchase_type: 1, expires_at: tomorrow }, { ...product("25", Kind.effect, "Cloud"), purchase_type: 1 },
  ], [moon, family, blue, { ...sun, name: "Replacement", premium_type: 2 }]);
  expect(await fetchWearables(session, Kind.decoration)).toEqual([
    { item: red.items[0], name: "Red", owned: true, premium: true, expires: Infinity },
    { item: sun.items[0], name: "Sun", owned: true, premium: false, expires: Date.parse(tomorrow) },
    { item: moon.items[0], name: "Moon", owned: false, premium: true, expires: Infinity },
    { item: blue.items[0], name: "Blue", owned: false, premium: false, expires: Infinity },
  ]);
  expect(service.request.mock.calls.map(([, path]) => path).sort()).toEqual([categories, purchases]);
});

test("one fresh purchase read validates all slots and preserves bundle children without granting unmatched listings", async () => {
  const frame = product("31", Kind.frame, "Border"), plate = product("32", Kind.nameplate, "Plate");
  const effect = product("33", Kind.effect, "Spark"), ring = product("34", Kind.decoration, "Ring");
  const rows = [
    { sku_id: "30", type: Kind.bundle, name: "Box", purchase_type: 7, expires_at: tomorrow,
      bundled_products: [frame, plate, effect], items: [...frame.items, ...plate.items, ...ring.items, { sku_id: "33", type: Kind.frame }] },
    { ...effect, purchase_type: 1 }, { ...ring, purchase_type: 1, variants: [ring, product("35", Kind.decoration, "Gem")] },
  ];
  const session = panel(rows);
  expect(await fetchOwnedWearables(session)).toEqual([
    { item: frame.items[0], name: "Border", owned: true, premium: true, expires: Date.parse(tomorrow) },
    { item: plate.items[0], name: "Plate", owned: true, premium: true, expires: Date.parse(tomorrow) },
    { item: effect.items[0], name: "Spark", owned: true, premium: false, expires: Infinity },
    { item: ring.items[0], name: "Ring", owned: true, premium: false, expires: Infinity },
  ]);
  expect(service.request.mock.calls).toEqual([["GET", purchases, { variants_return_style: ["2"] }, undefined]]);
  service.request.mockResolvedValueOnce({ status: 200, body: [] });
  expect(await fetchOwnedWearables(session)).toEqual([]);
});

test("duplicates keep their position but a paid grant beats a Nitro claim and the longest paid grant wins", async () => {
  const item = { ...product("42", Kind.effect, "Rain"), premium_type: 2 };
  const session = panel([
    { ...item, purchase_type: 7 }, { ...product("43", Kind.effect, "Clouds"), purchase_type: 1 },
    { ...item, purchase_type: 1, expires_at: "2026-03-01T13:00:00Z" },
    { ...item, purchase_type: 1, expires_at: tomorrow }, { ...item, purchase_type: 7 },
  ]);
  expect(await fetchOwnedWearables(session)).toMatchObject([
    { name: "Rain", premium: false, expires: Date.parse(tomorrow) }, { name: "Clouds" },
  ]);
});

test("invalid purchase identities, slots, dates and grant types cannot authorize matching catalog art", async () => {
  const ring = product("51", Kind.decoration, "Ring"), row = { ...ring, purchase_type: 1 };
  const session = panel([
    null, { ...row, sku_id: "52" }, { ...row, type: Kind.effect }, { ...row, items: null },
    { ...row, expires_at: "not a date" }, { ...row, expires_at: 123 }, { ...row, purchase_type: "7" },
    { ...row, type: Kind.variants, sku_id: "53", variants: [ring] },
    { ...product("01", Kind.decoration, "Bad id"), purchase_type: 1 },
  ], [ring]);
  expect(await fetchWearables(session, Kind.decoration)).toEqual([
    { item: ring.items[0], name: "Ring", owned: false, premium: false, expires: Infinity },
  ]);
  expect(await fetchOwnedWearables(session)).toEqual([]);
  await expect(fetchOwnedWearables(panel({ purchases: [row] }))).rejects.toThrow();
  await expect(fetchOwnedWearables(panel([row, { ...product("51", Kind.effect, "Spark"), purchase_type: 1 }]))).rejects.toThrow();
});

test("gateway replacement invalidates pending inventory even for the same account", async () => {
  const session = panel([{ ...product("61", Kind.frame, "Border"), purchase_type: 1 }]);
  const result = fetchWearables(session, Kind.frame);
  ready("replacement");
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  await expect(fetchOwnedWearables(session)).rejects.toMatchObject({ name: "AbortError" });
});

test("perk 18 in the first uint64 word supersedes tier defaults and malformed masks fail closed", () => {
  const tier = { ...ME, premium_type: 2 };
  expect(canWearPremium({ ...tier, perks: null })).toBe(true);
  expect(canWearPremium({ ...tier, premium_type: 1, perks: undefined })).toBe(false);
  const bit = 1n << 18n;
  for (const word of [Number(bit), String((1n << 63n) | bit)]) {
    expect(canWearPremium({ ...ME, premium_type: 0, perks: { active_perks_bitmask: [word] } })).toBe(true);
  }
  for (const mask of [[], ["0", String(bit)], ["bad"], [-1], [1.5], [Number.MAX_SAFE_INTEGER + Number(bit)],
    [String((1n << 64n) | bit)], { 0: String(bit) }]) {
    expect(canWearPremium({ ...tier, perks: { active_perks_bitmask: mask } })).toBe(false);
  }
});
