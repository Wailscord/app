import { GAME_COMMERCE_FIXTURE as game } from "../fixtures/gameCommerce";
import { hubApplications } from "../fixtures/guildSpace";
import { ME, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, NOW, iso, sf } from "../util";
import { fail, notFound, ok, q1, type Route } from "./core";
import { wishlistCollectibles } from "./shop";

const mode = () => new URLSearchParams(globalThis.location?.search).get("profileContent");
const id = sf(NOW - 6 * DAY, 487);
const nitro = { id: "521847234246082599", application_id: "521842831262875670", type: 5, name: "Nitro", product_line: 1 };
const applications = hubApplications.filter((app) => app.id === game.applicationId);
interface Owner { skus: string[]; visibility: number; updated_at: string }
const owners = new WeakMap<MockState, Owner>();
function owner(state: MockState) {
  let list = owners.get(state);
  if (!list && mode()?.startsWith("owner")) {
    list = { skus: [game.skuId, nitro.id], visibility: 0, updated_at: iso(NOW - DAY) };
    owners.set(state, list);
  }
  return list;
}
export function ownerSettings(state: MockState) {
  const list = owner(state);
  if (list) return { [id]: { visibility: list.visibility, updated_at: list.updated_at } };
  return {};
}
function catalog(state: MockState) {
  return [...state.gameCommerce.listings.map(({ sku }) => ({ ...sku, product_line: 14 })), ...wishlistCollectibles];
}
function response(state: MockState, list: Owner) {
  const products = [nitro, ...catalog(state)];
  const wishlist_items = list.skus.flatMap((sku_id) => {
    const sku = products.find((item) => item.id === sku_id);
    if (!sku) return [];
    return [{ sku_id, sku_name: sku.name, sku_product_line: sku.product_line, sku, added_at: list.updated_at,
      is_owned: state.shop.purchases.has(sku_id) || state.gameCommerce.entitlements.some((entitlement) => entitlement.sku_id === sku_id) }];
  });
  return ok(structuredClone({ id, user_id: ME.id, wishlist_items, applications }));
}
function save(state: MockState, list: Owner) {
  if (mode() === "owner-write-error") return fail(503, 0, "Wishlist edit failed");
  list.updated_at = iso(Date.now());
  owners.set(state, list);
  return response(state, list);
}
const itemPath = /^\/users\/@me\/wishlists\/(\d+)\/items\/(\d+)$/;
export const ownerWishlistRoutes: Route[] = [
  { method: "GET", pattern: /^\/wishlist\/gift-recommendations$/, handler: (r, s) => {
    const owner = q1(r, "user_ids");
    const variant = mode();
    const recipient = owner === U.nova.id && !!variant && !["hidden", "private"].includes(variant);
    if ((owner !== ME.id && !recipient) || r.query.user_ids?.length !== 1 || q1(r, "localize") !== "true") return fail(400, 50035, "Missing recommendation scope");
    const skus = catalog(s).filter((sku) => r.query.application_ids?.includes(sku.application_id) && !s.shop.purchases.has(sku.id))
      .slice(0, Number(q1(r, "max_recommendations")));
    const reasons = recipient ? Object.fromEntries(skus.map((sku) => [sku.id, { [U.nova.id]: "RECOMMENDATION" }])) : {};
    return ok(structuredClone({ skus, applications, skus_to_user_and_reason: reasons }));
  } },
  { method: "GET", pattern: /^\/wishlists\/(\d+)$/, matches: (r) => r.params[0] === id, handler: (r, s) => {
    const list = owner(s);
    if (!list || q1(r, "source") !== "user_profile") return notFound("Wishlist");
    if (mode() === "owner-error") return fail(503, 0, "Wishlist unavailable");
    return response(s, list);
  } },
  { method: "POST", pattern: /^\/users\/@me\/wishlist\/items$/, handler: (r, s) => {
    const sku = r.body.sku_id;
    if (typeof sku !== "string" || sku !== nitro.id && !catalog(s).some((item) => item.id === sku)) return notFound("SKU");
    const list = owner(s);
    if (list?.skus.includes(sku)) return fail(400, 50035, "Already on your wishlist");
    return save(s, { visibility: list?.visibility ?? 1, skus: [sku, ...list?.skus ?? []], updated_at: iso(NOW) });
  } },
  { method: "PATCH", pattern: /^\/users\/@me\/wishlists\/(\d+)$/, handler: (r, s) => {
    const list = owner(s), visibility = r.body.visibility;
    if (!list || id !== r.params[0]) return notFound("Wishlist");
    if (visibility !== 0 && visibility !== 1) return fail(400, 50035, "Invalid visibility");
    return save(s, { ...list, visibility });
  } },
  { method: "DELETE", pattern: itemPath, handler: (r, s) => {
    const list = owner(s);
    if (!list || id !== r.params[0] || !list.skus.includes(r.params[1])) return notFound("Wishlist item");
    return save(s, { ...list, skus: list.skus.filter((sku) => sku !== r.params[1]) });
  } },
  { method: "PATCH", pattern: itemPath, handler: (r, s) => {
    const list = owner(s), sku = r.params[1];
    if (!list || id !== r.params[0] || !list.skus.includes(sku)) return notFound("Wishlist item");
    const skus = list.skus.filter((value) => value !== sku);
    const previous = r.body.previous_sku_id, next = r.body.next_sku_id;
    const index = previous == null ? 0 : skus.indexOf(String(previous)) + 1;
    if ((skus[index - 1] ?? null) !== previous || (skus[index] ?? null) !== next) return fail(400, 50035, "Wishlist order changed");
    skus.splice(index, 0, sku);
    return save(s, { ...list, skus });
  } },
];
