import { api } from "@/stores/actions/messages";
import { snowflake } from "@/utils/snowflake";
import { billingAccess, billingSessionId, type SubscriptionPlan } from "@/views/billing/data";
import { activeEntitlement, type CommerceSKU, type Entitlement, type Price, type StorefrontAsset } from "@/views/gameProfile/commerce/data";
import { appListings, appStoreSession, available, storeTestGeneration, validPrice, type Benefit, type LayoutListing } from "./listings";

const GUILD_PLAN = 128, PERSONAL_PLAN = 256;
const PLAN_SCOPE = GUILD_PLAN | PERSONAL_PLAN;

interface Plan extends SubscriptionPlan {
  name?: string;
  prices?: { 0?: { country_prices?: { prices: Price[] } } };
}
export interface AppSubscription {
  id: string; user_id: string; type: number; status: number; current_period_start: string; current_period_end: string;
  created_at?: string; eligible_payment_gateways?: number[] | null; gift_subscription?: unknown;
  currency: string; payment_source_id?: string | null; payment_gateway?: number;
  metadata?: { application_subscription_guild_id?: string | null } | null;
  items: { id?: string; plan_id: string; quantity: number }[];
  renewal_mutations?: { items: AppSubscription["items"] } | null;
}
interface PlanGroup {
  id: string;
  skuIds: string[];
  plans: Map<string, Plan>;
}
interface GrantWindow { start: number; end: number }
export interface DirectoryProduct {
  listingId: string;
  sku: CommerceSKU;
  title: string;
  description?: string;
  image?: StorefrontAsset;
  benefits?: Benefit[];
  state: "available" | "unavailable" | "acquired" | "current" | "upcoming";
  plan?: SubscriptionPlan & { name?: string };
  scope?: "user" | "guild";
  group?: PlanGroup;
  ownership?: GrantWindow[];
  changeAt?: number;
}

function grantWindow(grant: Entitlement, now: number, sandbox: boolean): GrantWindow | undefined {
  const start = grant.starts_at == null ? -Infinity : Date.parse(grant.starts_at);
  if (!activeEntitlement(grant, Math.max(start, now), sandbox)) return;
  return { start, end: grant.ends_at == null ? Infinity : Date.parse(grant.ends_at) };
}

export function nextGrantChange(windows: readonly GrantWindow[] | undefined, now: number) {
  let next = Infinity;
  if (windows) for (const { start, end } of windows) {
    if (start > now) next = Math.min(next, start);
    else if (end > now) next = Math.min(next, end);
  }
  return next;
}

export function productStateAt(row: DirectoryProduct, now = Date.now()): DirectoryProduct["state"] {
  if (!row.ownership) return row.state;
  if (row.ownership.some(({ start, end }) => start <= now && now < end)) return "acquired";
  return available(row.sku) ? "available" : "unavailable";
}

export function sameStoreProduct(row: DirectoryProduct, expected: DirectoryProduct) {
  return row.listingId === expected.listingId && row.sku.application_id === expected.sku.application_id &&
    row.sku.id === expected.sku.id && row.sku.type === expected.sku.type && row.sku.name === expected.sku.name &&
    row.title === expected.title && row.scope === expected.scope && row.group?.id === expected.group?.id &&
    row.plan?.id === expected.plan?.id && row.plan?.price === expected.plan?.price && row.plan?.currency === expected.plan?.currency &&
    row.plan?.interval === expected.plan?.interval && row.plan?.interval_count === expected.plan?.interval_count &&
    row.sku.price?.amount === expected.sku.price?.amount && row.sku.price?.currency === expected.sku.price?.currency;
}

export function planPrice(plan: Plan, currency?: string) {
  const prices = plan.prices?.[0]?.country_prices?.prices;
  const price = plan.prices == null ? { amount: plan.price, currency: plan.currency } :
    currency ? prices?.find((row) => row.currency === currency) : prices?.[0];
  if (!validPrice(price) || !snowflake(plan.id) || !Number.isSafeInteger(plan.interval_count) || plan.interval_count < 1 ||
    !(plan.interval === 1 || plan.interval === 2 && plan.interval_count === 1)) return;
  return { id: plan.id, sku_id: plan.sku_id, name: plan.name, interval: plan.interval, interval_count: plan.interval_count,
    price: price.amount, currency: price.currency };
}

export function matchesAppSubscription(sub: AppSubscription, account: string, guildId: string | null) {
  return sub.user_id === account && sub.type === 3 && !sub.gift_subscription && [1, 2, 3, 6, 7, 8, 9].includes(sub.status) &&
    (sub.metadata?.application_subscription_guild_id ?? null) === guildId;
}

async function resolvePlans(products: DirectoryProduct[], account: string, guildId: string | null, sandbox: boolean) {
  if (!products.length) return [];
  const byPlan = new Map<string, DirectoryProduct>();
  const [subscriptions] = await Promise.all([
    !sandbox && products.some((row) => row.scope === (guildId ? "guild" : "user")) ? api<AppSubscription[]>("GET", "/users/@me/billing/subscriptions") : [],
    Promise.all(products.map(async (row) => {
      const options = await api<Plan[]>("GET", `/store/published-listings/skus/${row.sku.id}/subscription-plans`);
      for (const option of options) {
        if (option.sku_id !== row.sku.id) continue;
        const plan = planPrice(option);
        if (!plan) continue;
        if (byPlan.has(plan.id)) throw new Error("Ambiguous subscription plan");
        byPlan.set(plan.id, row);
        row.group?.plans.set(plan.id, option);
        row.plan ??= plan;
      }
      if (!row.plan) row.state = "unavailable";
    })),
  ]);
  const seen = new Set<PlanGroup>();
  for (const active of subscriptions) {
    if (!matchesAppSubscription(active, account, guildId)) continue;
    for (const item of active.items) {
      const current = byPlan.get(item.plan_id), group = current?.group;
      if (!current || !group || current.scope !== (guildId ? "guild" : "user") || seen.has(group)) continue;
      seen.add(group);
      if (current.state === "unavailable") continue;
      current.state = "current";
      for (const tier of products) {
        if (tier.group !== group || !tier.plan) continue;
        const option = group.plans.get(tier === current ? item.plan_id : tier.plan.id);
        if (option) tier.plan = planPrice(option, active.currency) ?? planPrice(option);
      }
      if (active.status === 3) continue;
      const next = active.renewal_mutations?.items?.find(({ plan_id }) => group.plans.has(plan_id));
      if (!next || next.plan_id === item.plan_id) continue;
      const upcoming = byPlan.get(next.plan_id);
      if (!upcoming || upcoming !== current && upcoming.state !== "available") continue;
      if (upcoming !== current) {
        upcoming.state = "upcoming";
        const renewal = group.plans.get(next.plan_id);
        if (renewal) upcoming.plan = planPrice(renewal, active.currency) ?? planPrice(renewal);
      }
      const end = Date.parse(active.current_period_end);
      if (Number.isFinite(end)) current.changeAt = upcoming.changeAt = end;
    }
  }
  products.sort((a, b) => (a.plan?.price ?? 0) - (b.plan?.price ?? 0));
  return subscriptions;
}

export async function directoryProducts(id: string, account: string) {
  const { plans, items, testGeneration } = await catalog(id, account, null);
  return { plans, items, testGeneration };
}

export async function appTierSnapshot(row: DirectoryProduct, account: string, guildId: string | null) {
  const { plans, subscriptions, grants } = await catalog(row.sku.application_id, account, guildId);
  const target = plans.find((tier) => tier.sku.id === row.sku.id);
  if (!target?.group || !target.plan || target.state !== "available" || target.scope !== (guildId ? "guild" : "user") ||
      target.group.id !== row.group?.id || target.listingId !== row.listingId || target.plan.id !== row.plan?.id ||
      target.sku.name !== row.sku.name || target.title !== row.title) throw new Error("This subscription is no longer available.");
  const group = target.group;
  if (!group.skuIds.every((id) => plans.some((tier) => tier.group === group && tier.sku.id === id && tier.plan))) {
    throw new Error("Discord did not return every tier for this subscription.");
  }
  const matches = subscriptions.filter((sub) => matchesAppSubscription(sub, account, guildId) && sub.items.some((item) => group.plans.has(item.plan_id)));
  if (matches.length > 1) throw new Error("Discord returned multiple subscriptions for one tier group.");
  const active = matches[0] ?? null;
  const now = Date.now();
  if (grants.some((grant) => group.skuIds.includes(grant.sku_id) && activeEntitlement(grant, now, false) &&
      !active?.items.some((item) => group.plans.get(item.plan_id)?.sku_id === grant.sku_id))) {
    throw new Error("This subscription is already active.");
  }
  return { tier: target, group, plan: target.plan, active };
}

export function publishedProducts({ layout, byId, match }: Awaited<ReturnType<typeof appListings>>, allowAdult: boolean, plansOnly = false) {
  const groups = new Map<string, (PlanGroup & { flags: number }) | null>();
  for (const { sku } of byId.values()) {
    if (sku.type !== 6 || !Array.isArray(sku.bundled_sku_ids)) continue;
    const group: PlanGroup & { flags: number } = { id: sku.id, flags: sku.flags, skuIds: sku.bundled_sku_ids, plans: new Map() };
    for (const child of group.skuIds) groups.set(child, groups.has(child) ? null : group);
  }
  const seen = new Set<string>();
  function products(items: LayoutListing[], subscription: boolean) {
    const result: DirectoryProduct[] = [];
    for (const item of items) {
      const listing = match(item, subscription);
      if (!listing || !allowAdult && listing.sku.show_age_gate || seen.has(item.sku.id)) continue;
      const { sku } = listing;
      const product: DirectoryProduct = { listingId: listing.id, sku, title: sku.name, description: listing.description?.trim() || item.description?.default?.trim(),
        state: available(sku) ? "available" : "unavailable" };
      if (subscription) {
        const scope = sku.flags & PLAN_SCOPE;
        const group = groups.get(sku.id);
        if (!group || !Number.isSafeInteger(group.flags) || scope !== GUILD_PLAN && scope !== PERSONAL_PLAN ||
            (group.flags & PLAN_SCOPE) !== scope) continue;
        product.group = group;
        product.scope = scope === GUILD_PLAN ? "guild" : "user";
        product.image = item.thumbnail ?? listing.thumbnail;
        product.title = item.summary?.default || listing.summary || sku.name;
        product.benefits = item.benefits ?? listing.benefits;
      } else {
        product.image = listing.header_background ?? item.header_background;
      }
      seen.add(sku.id);
      result.push(product);
    }
    return result;
  }
  return { plans: products(layout.subscriptions, true), items: plansOnly ? [] : products(layout.otps, false) };
}

function guildEntitlements(guildId: string) {
  return api<Entitlement[]>("GET", `/guilds/${guildId}/entitlements`, undefined, { with_sku: ["true"], with_application: ["true"] });
}

export async function serverTierWindows(id: string, account: string, guildId: string, plans: DirectoryProduct[]) {
  const current = appStoreSession();
  const session = billingSessionId();
  current();
  billingAccess(guildId, account, session);
  const rows = await guildEntitlements(guildId);
  current();
  billingAccess(guildId, account, session);
  const now = Date.now();
  const windows = [];
  for (const grant of rows) {
    if (grant.guild_id !== guildId || grant.application_id !== id || !snowflake(grant.id) || grant.type === 2) continue;
    if (!plans.some((row) => row.scope === "guild" && row.sku.application_id === id && row.sku.id === grant.sku_id)) continue;
    const window = grantWindow(grant, now, false);
    if (window) windows.push({ skuId: grant.sku_id, ...window });
  }
  return windows;
}

async function catalog(id: string, account: string, guildId: string | null) {
  const session = billingSessionId();
  if (!snowflake(id)) throw new Error("Invalid app");
  const testGeneration = storeTestGeneration(id);
  function check() {
    billingAccess(guildId, account, session);
    if (testGeneration !== storeTestGeneration(id)) throw new DOMException("Reopen the app store.", "AbortError");
  }
  check();
  const [listings, entitlements] = await Promise.all([
    appListings(id),
    guildId ? guildEntitlements(guildId)
      : api<Entitlement[]>("GET", `/users/@me/applications/${id}/entitlements`, undefined, { exclude_consumed: ["false"] }),
  ]);
  check();
  const grants = entitlements.filter((row) => row.application_id === id &&
    (guildId ? row.guild_id === guildId : row.user_id === account && row.guild_id == null));
  const { plans, items } = publishedProducts(listings, true, !!guildId);
  const subscriptions = await resolvePlans(plans, account, guildId, !!testGeneration);
  check();
  const now = Date.now();
  for (const product of items) {
    if (product.sku.type !== 2) continue;
    for (const grant of grants) {
      if (grant.sku_id !== product.sku.id) continue;
      const window = grantWindow(grant, now, !!testGeneration);
      if (!window) continue;
      if (window.start <= now && window.end === Infinity) {
        product.state = "acquired";
        product.ownership = undefined;
        break;
      }
      (product.ownership ??= []).push(window);
    }
    product.state = productStateAt(product, now);
  }
  return { plans, items, grants, subscriptions, testGeneration };
}
