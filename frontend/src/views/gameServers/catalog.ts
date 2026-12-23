import type { User } from "@/discord/types";
import { api } from "@/stores/actions/messages";
import { hostingEnabled } from "@/stores/gameServerAccess";
import { snowflake } from "@/utils/snowflake";

const application = "1340102344645283891";
interface Price { amount: number; currency: string }
interface SKU {
  id: string; type: number; application_id?: string; name: string;
  prices?: Record<string, { country_prices?: { prices?: Price[] } }>;
  tenant_metadata?: { plan_features?: { title: string; description: string }[] };
}
interface Product {
  id: string; application_id?: string; name: string; skus: SKU[];
  tenant_metadata?: { guild_monetization?: { game_server?: { game_application_id?: string } } };
}
interface Catalog { collections: { application_id: string; products?: Product[] }[] }
export interface HostingPlan extends Price {
  id: string; name: string; nitro?: number; players?: string; memory?: string; unit?: string; cpu?: string;
}
export interface HostedGame { id: string; gameId: string; name: string; plans: HostingPlan[]; cheapest: HostingPlan }

export function shopDiscount(user?: User) {
  if (user?.perks == null) return user?.premium_type === 2;
  const word = (user.perks as { active_perks_bitmask?: (string | number)[] }).active_perks_bitmask?.[0];
  return word != null && (typeof word !== "number" || Number.isSafeInteger(word)) && /^\d{1,20}$/.test(String(word)) &&
    (BigInt(word) & (1n << 24n | 1n << 18n)) !== 0n;
}

function price(sku: SKU, lane: 0 | 4) {
  const row = sku.prices?.[lane]?.country_prices?.prices?.[0];
  if (row && Number.isSafeInteger(row.amount) && row.amount > 0 && typeof row.currency === "string" && /^[a-z]{3}$/i.test(row.currency)) {
    return { amount: row.amount, currency: row.currency.toLowerCase() };
  }
}

function plan(sku: SKU): HostingPlan | undefined {
  if (sku?.type !== 5 || !snowflake(sku.id) || sku.application_id != null && sku.application_id !== application ||
    typeof sku.name !== "string" || !sku.name.trim()) return;
  const standard = price(sku, 0), discounted = price(sku, 4);
  if (!standard) return;
  const nitro = discounted?.currency === standard.currency && discounted.amount < standard.amount ? discounted.amount : undefined;
  const features = sku.tenant_metadata?.plan_features;
  const feature = (pattern: RegExp) => Array.isArray(features) ? features.find((entry) => typeof entry?.title === "string" &&
    typeof entry.description === "string" && pattern.test(entry.description))?.title : undefined;
  const ram = feature(/ram|memory/i)?.trim(), match = ram?.match(/^([\d.]+)\s*(.*)$/);
  return { ...standard, nitro, id: sku.id, name: sku.name, players: feature(/player/i), memory: match?.[1] ?? ram,
    unit: match?.[2], cpu: feature(/cpu/i) };
}

export function hostingGames(catalog: Catalog): HostedGame[] {
  const games: HostedGame[] = [];
  const seen = new Set<string>();
  for (const collection of catalog.collections) {
    if (collection?.application_id !== application) continue;
    for (const product of collection.products ?? []) {
      const gameId = product?.tenant_metadata?.guild_monetization?.game_server?.game_application_id;
      if (!snowflake(gameId) || !snowflake(product.id) || seen.has(product.id) || typeof product.name !== "string" ||
        !product.name.trim() || product.application_id != null && product.application_id !== application || !Array.isArray(product.skus)) continue;
      const plans: HostingPlan[] = [];
      const ids = new Set<string>();
      let cheapest: HostingPlan | undefined;
      for (const sku of product.skus) {
        const row = plan(sku);
        if (!row) continue;
        if (ids.has(row.id) || cheapest && row.currency !== cheapest.currency) throw new Error("Ambiguous hosting plan group");
        ids.add(row.id);
        plans.push(row);
        if (!cheapest || row.amount < cheapest.amount) cheapest = row;
      }
      if (!cheapest) continue;
      seen.add(product.id);
      games.push({ id: product.id, gameId, name: product.name, plans, cheapest });
    }
  }
  return games;
}

export async function hostingCatalog(locale: string, signal?: AbortSignal) {
  if (!hostingEnabled()) throw new DOMException("Game server access changed", "AbortError");
  const body = await api<Catalog>("GET", "/storefront/collections/applications", undefined, {
    application_id: [application], locale: [locale], with_bundled_skus: ["true"], include_google_sku_ids: ["false"],
    include_unpublished_products: ["false"], include_unpublished_collections: ["false"], ignore_cache: ["false"],
    sku_types: ["5", "6"], include_pricing: ["true"],
  }, undefined, signal);
  return hostingGames(body);
}

interface Region { id: string; name: string; country_code?: string; enabled: boolean }
interface Availability { creation_disabled?: boolean; regions: Region[] }
export async function hostingRegions(signal?: AbortSignal) {
  if (!hostingEnabled()) throw new DOMException("Game server access changed", "AbortError");
  const body = await api<Availability>("GET", "/users/@me/game-server-regions", undefined, undefined, undefined, signal);
  if (!Array.isArray(body?.regions) || body.creation_disabled != null && typeof body.creation_disabled !== "boolean") throw new Error("Missing regions");
  const ids = new Set<string>();
  for (const region of body.regions) {
    if (typeof region?.id !== "string" || !region.id || ids.has(region.id) || typeof region.name !== "string" || !region.name.trim()) {
      throw new Error("Ambiguous hosting region");
    }
    ids.add(region.id);
  }
  return { disabled: body.creation_disabled === true, regions: body.regions.sort((a, b) => a.name.localeCompare(b.name)) };
}
