import type { GuildProduct } from "@/views/serverShop/data";
import type { CreatorProduct } from "@/stores/actions/serverCreatorProducts";
import { hasPermission, Permissions } from "@/utils/permissions";
import { guildPermissions } from "../permissions";
import { G, seller } from "../fixtures/guilds";
import { DAYLIGHT_PRODUCT } from "../fixtures/roleSubscriptions";
import type { MockState } from "../state";
import { fail, notFound, ok, type Req, type Route } from "./core";
import { offlinePurchase, purchaseQuote } from "./gameCommerce";

const common = { guild_id: G.lounge.id, application_id: "1400000000000000072", published: true };
const products: GuildProduct[] = [
  { ...common, ...DAYLIGHT_PRODUCT, description: "Two illustrations for your desktop and phone, in the colors of the lounge.",
    published_at: "2025-08-03T19:00:00Z", price_tier: 299, price: { currency: "usd", amount: 299 }, attachments_count: 2,
    attachments: [{ id: "1400000000000007031", filename: "Daylight-desktop.png", size: 3145728 }, { id: "1400000000000007032", filename: "Daylight-mobile.png", size: 1258291 }] },
  { ...common, id: "1400000000000007012", name: "After Hours", description: "Wear the Supporter role in Wailscord Lounge.",
    published_at: "2025-08-02T09:00:00Z", price_tier: 499, price: { currency: "usd", amount: 499 }, role_id: G.lounge.role.Supporter, attachments_count: 0 },
  { ...common, id: "1400000000000007013", name: "Studio Pack", description: "A printable reference guide and a role for our studio sessions.",
    published_at: "2025-08-09T15:00:00Z", price_tier: 699, price: { currency: "usd", amount: 699 }, role_id: G.lounge.role.Contributors, attachments_count: 1,
    attachments: [{ id: "1400000000000007033", filename: "Studio-guide.pdf", size: 1572864 }] },
];

const catalogs = new WeakMap<MockState, CreatorProduct[]>();
export function mockCreatorProducts(state: MockState): CreatorProduct[] {
  let rows = catalogs.get(state);
  if (!rows) {
    rows = seller && !G.lounge.properties.features.includes("PRODUCTS_AVAILABLE_FOR_PURCHASE") ? [] : structuredClone(products);
    catalogs.set(state, rows);
  }
  return rows;
}

function lookup(req: Req, s: MockState) {
  return mockCreatorProducts(s).find((entry) => entry.id === req.params[0] && entry.published);
}
function matches(req: Req, s: MockState) { return lookup(req, s) != null; }
function listings(s: MockState) {
  const admin = hasPermission(guildPermissions(G.lounge), Permissions.ADMINISTRATOR);
  return mockCreatorProducts(s).filter((row) => row.published || admin)
    .map((product) => ({ ...product, has_entitlement: s.roleSubscriptions.productGrants.some((e) => e.sku_id === product.id) }));
}

export const serverProductRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/products\/listings(?:\/(\d+))?$/, handler: (req, s) => {
    if (req.params[0] !== common.guild_id) return notFound("Guild");
    const rows = listings(s);
    if (!req.params[1]) return ok({ listings: rows });
    const product = rows.find((row) => row.id === req.params[1]);
    return product ? ok(product) : notFound("Product");
  } },
  { method: "GET", pattern: /^\/store\/skus\/(\d+)$/, matches, handler: (req, s) => ok({ ...lookup(req, s), type: 2, flags: 4 }) },
  { method: "GET", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches, handler: (req, s) => {
    const product = lookup(req, s);
    return product?.price ? ok(purchaseQuote(s.gameCommerce, req, product.price.amount)) : notFound("Product");
  } },
  { method: "POST", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches, handler: (req, s) => {
    const product = lookup(req, s);
    if (!product?.price || req.body.gift || req.body.test_mode) return fail(400, 50035, "Invalid product");
    return offlinePurchase(req, s, { applicationId: product.application_id, amount: product.price.amount, grants: s.roleSubscriptions.productGrants });
  } },
];
