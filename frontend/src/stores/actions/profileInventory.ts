import { hasNitroPerk } from "@/discord/nitroPerk";
import type { User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import type { PrivatePanelSession } from "./privatePanelSession";
import { fetchWearCategories, Kind, type ShopCategory, type ShopItem, type ShopProduct } from "./shop";

export type WearKind = 0 | 1 | 2 | 3;
export interface Wearable {
  item: ShopItem;
  name: string;
  owned: boolean;
  premium: boolean;
  expires: number;
}

export function canWearPremium(user: User): boolean {
  return hasNitroPerk(user, 18);
}

interface Purchase extends ShopProduct {
  purchase_type: number;
  expires_at?: string | null;
}

function purchases(session: PrivatePanelSession) {
  return session.request<Purchase[]>("GET", "/users/@me/collectibles-purchases", undefined, { variants_return_style: ["2"] });
}

function inventory(rows: Purchase[], kind?: WearKind, categories?: ShopCategory[]): Wearable[] {
  if (!Array.isArray(rows)) throw new Error("Invalid collectible purchases");
  const now = Date.now();
  const choices = new Map<string, Wearable>();

  function add(product: ShopProduct, purchaseType?: number, expires = Infinity) {
    if (!snowflake(product?.sku_id) || !Array.isArray(product.items)) return;
    const owned = purchaseType != null;
    for (const item of product.items) {
      if (!snowflake(item?.sku_id) || !Number.isInteger(item.type) || item.type < Kind.decoration || item.type > Kind.frame) continue;
      const previous = choices.get(item.sku_id);
      if (!owned && (item.type !== kind || previous)) continue;

      let listing = product;
      if (product.type === Kind.bundle) {
        if (item.sku_id === product.sku_id) continue;
        if (product.bundled_products != null) {
          if (!Array.isArray(product.bundled_products)) continue;
          const child = product.bundled_products.find((p) => p?.sku_id === item.sku_id && p.type === item.type);
          if (!child) continue;
          listing = child;
        }
      } else if (product.sku_id !== item.sku_id || product.type !== item.type) continue;
      if (typeof listing.name !== "string" || !listing.name.trim()) continue;

      const premium = owned ? purchaseType === 7 : (listing.premium_type ?? product.premium_type) != null;
      if (previous) {
        if (previous.item.type !== item.type) throw new Error("Conflicting collectible slots");
        if (previous.premium === premium ? previous.expires >= expires : !previous.premium) continue;
      }
      choices.set(item.sku_id, { item, name: listing.name, owned, premium, expires });
    }
  }

  for (const row of rows) {
    if (!snowflake(row?.sku_id) || !Number.isSafeInteger(row.purchase_type) || row.purchase_type <= 0) continue;
    if (row.expires_at != null && typeof row.expires_at !== "string") continue;
    const expires = row.expires_at == null ? Infinity : Date.parse(row.expires_at);
    if (!(expires > now)) continue;
    if (row.type === Kind.variants) {
      const variant = Array.isArray(row.variants) && row.variants.find((v) => v?.sku_id === row.sku_id);
      if (variant) add(variant, row.purchase_type, expires);
    } else add(row, row.purchase_type, expires);
  }
  if (!categories) return [...choices.values()];
  for (const category of categories) {
    for (const product of category.products) {
      if (product.type === Kind.variants) {
        if (Array.isArray(product.variants)) for (const variant of product.variants) add(variant);
      } else add(product);
    }
  }
  const results: Wearable[] = [];
  for (const choice of choices.values()) if (choice.item.type === kind) results.push(choice);
  return results;
}

export async function fetchWearables(session: PrivatePanelSession, kind: WearKind): Promise<Wearable[]> {
  const [rows, categories] = await Promise.all([purchases(session), fetchWearCategories(session)]);
  session.assertCurrent();
  return inventory(rows, kind, categories);
}

export async function fetchOwnedWearables(session: PrivatePanelSession): Promise<Wearable[]> {
  const rows = await purchases(session);
  session.assertCurrent();
  return inventory(rows);
}
