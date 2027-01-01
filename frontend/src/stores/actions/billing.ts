import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import { compareIds, snowflake } from "@/utils/snowflake";
import { externalSubscription } from "@/views/billing/data";
import type { AppSubscription } from "@/views/discoverApps/storeData";
import type { NitroSubscription } from "@/views/nitroSubscription/model";
import type { PrivatePanelSession } from "./privatePanelSession";

interface Product {
  sku_id?: string;
  sku?: { name?: string | { default: string } };
  subscription_plan?: { name: string };
}

interface Subscription {
  id: string;
  type: number;
  status: number;
  current_period_start: string;
  current_period_end: string;
  entitlements?: Product[];
  canceled_at?: string | null;
}

function productName(product: Product): string | undefined {
  const name = product.sku?.name;
  const title = product.subscription_plan?.name ?? (typeof name === "string" ? name : name?.default);
  if (typeof title === "string" && title.trim()) return title;
  if (product.sku_id === "521847234246082599") return t("Ipxkog");
  if (product.sku_id === "978380684370378762") return t("UbWtn5");
}

function subscriptionName(type: number): string {
  if (type === 1) return "Discord Premium";
  if (type === 2) return t("QjL3vn");
  if (type === 3) return "App subscription";
  if (type === 4) return t("vCzwM7");
  return "Subscription";
}

function timestamp(value: string): number {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error("Invalid billing date");
  return ms;
}

export interface AppMembership {
  id: string; account: string; guildId: string | null; planId: string; renewalId?: string;
  status: number; start: number; end: number; currency: string; external: boolean;
}

export function appMembership(sub: AppSubscription, account: string): AppMembership | undefined {
  if (sub.user_id !== account || sub.type !== 3 || sub.gift_subscription || ![1, 2, 3, 6, 7, 8, 9].includes(sub.status)) return;
  const guildId = sub.metadata?.application_subscription_guild_id ?? null;
  const renewal = sub.renewal_mutations?.items;
  if (!snowflake(sub.id) || guildId !== null && !snowflake(guildId) || !Array.isArray(sub.items) || sub.items.length !== 1 ||
      !snowflake(sub.items[0]?.plan_id) || sub.items[0].quantity !== 1 || !/^[a-z]{3}$/i.test(sub.currency) ||
      sub.renewal_mutations && (!Array.isArray(renewal) || renewal.length > 1 || renewal.length && (!snowflake(renewal[0]?.plan_id) || renewal[0].quantity !== 1))) return;
  const start = timestamp(sub.created_at ?? sub.current_period_start), end = timestamp(sub.current_period_end);
  return { id: sub.id, account, guildId, planId: sub.items[0].plan_id, renewalId: renewal?.[0]?.plan_id,
    status: sub.status, start, end, currency: sub.currency, external: externalSubscription(sub.payment_gateway) };
}

export interface HostingTarget {
  id: string; account: string; planId: string; itemId: string; renewalId?: string;
  start: number; end: number; status: number; currency: string; external: boolean;
}

export function hostingTarget(sub: AppSubscription & { canceled_at?: string | null }, account: string): HostingTarget | undefined {
  if (sub.type !== 4 || sub.user_id !== account || sub.gift_subscription || !snowflake(sub.id) ||
      ![1, 2, 3, 6, 7, 8, 9].includes(sub.status) || !/^[a-z]{3}$/i.test(sub.currency) || !Array.isArray(sub.items) || sub.items.length !== 1) return;
  const item = sub.items[0], renewal = sub.renewal_mutations?.items;
  if (!snowflake(item?.id) || !snowflake(item.plan_id) || item.quantity !== 1 ||
      sub.renewal_mutations && (!Array.isArray(renewal) || renewal.length !== 1 || !snowflake(renewal[0]?.plan_id) || renewal[0].quantity !== 1)) return;
  const start = Date.parse(sub.current_period_start), end = Date.parse(sub.current_period_end), now = Date.now();
  if (!(start <= now && end > now)) return;
  const status = sub.canceled_at != null ? 3 : sub.status;
  return { id: sub.id, account, itemId: item.id, planId: item.plan_id, renewalId: status === 3 ? undefined : renewal?.[0].plan_id,
    start, end, status, currency: sub.currency, external: externalSubscription(sub.payment_gateway) };
}

export type GiftedSubscription = AppSubscription & {
  canceled_at?: string | null;
  gift_subscription: { status: number; recipient_user_id?: string | null; acceptance_expires_at: string };
};

export function giftedSubscriptions(rows: readonly (Subscription & AppSubscription)[]): GiftedSubscription[] {
  return rows.filter((row): row is typeof row & GiftedSubscription => row.type === 5 && !!row.gift_subscription && row.status !== 4)
    .sort((a, b) => compareIds(b.id, a.id));
}

export function subscriptionInventory(session: PrivatePanelSession) {
  return session.request<(Subscription & AppSubscription)[]>("GET", "/users/@me/billing/subscriptions", undefined,
    { sync_level: ["2"], with_gift_subscription: ["true"] });
}

export function squadRole(user: CurrentUser | undefined) {
  if (user?.premium_type !== 2) return;
  const state = user.premium_state as { premium_source?: number; premium_subscription_group_role?: number } | undefined;
  if (state?.premium_source !== 4) return;
  if (state.premium_subscription_group_role === 1) return "owner";
  if (state.premium_subscription_group_role === 2) return "member";
}

export interface SquadPlan { id: string; status: number; end: number }
export function ownedSquadPlan(sub: AppSubscription, account: string): SquadPlan | undefined {
  if (sub.type === 1 && sub.user_id === account && !sub.gift_subscription && snowflake(sub.id) &&
      sub.items?.some((item) => item.plan_id === "1432523012455792640" && item.quantity === 1)) {
    return { id: sub.id, status: sub.status, end: timestamp(sub.current_period_end) };
  }
}

export async function fetchSubscriptions(session: PrivatePanelSession) {
  const subscriptions = await subscriptionInventory(session);
  const apps: AppMembership[] = [];
  const hosting: HostingTarget[] = [];
  let squad: SquadPlan | undefined;
  const seen = new Set<string>();
  const subscriptionStatuses: Record<number, string> = {
    0: "Unpaid", 1: t("B66Z+f"), 2: "Past due", 3: t("xSMZuf"), 4: t("nvhauu"),
    6: "On hold", 7: "Retrying payment", 8: t("6EKrh4"), 9: "Pause pending",
  };
  const rows = [], nitro: NitroSubscription[] = [], roles: AppSubscription[] = [];
  for (const sub of subscriptions) {
    if (!snowflake(sub.id) || seen.has(sub.id) || !Number.isInteger(sub.status)) throw new Error("Invalid subscription");
    seen.add(sub.id);
    if (sub.type === 3) {
      const app = appMembership(sub, session.account);
      if (app) apps.push(app);
      continue;
    }
    if (sub.type === 4) {
      const target = hostingTarget(sub, session.account);
      if (target) hosting.push(target);
      continue;
    }
    const plan = ownedSquadPlan(sub, session.account);
    if (plan && plan.status !== 4 && plan.status !== 0) {
      if (squad) throw new Error("Multiple Nitro Squad plans");
      squad = plan;
    }
    if (sub.status !== 4 && (sub.type === 1 && sub.user_id === session.account && !sub.gift_subscription || sub.type === 2)) {
      (sub.type === 1 ? nitro : roles).push(sub);
      continue;
    }
    const products = sub.entitlements?.map(productName).filter(Boolean);
    rows.push({
      id: sub.id,
      name: products?.length ? [...new Set(products)].join(", ") : subscriptionName(sub.type),
      status: subscriptionStatuses[sub.status] ?? "Unknown status",
      start: timestamp(sub.current_period_start),
      end: timestamp(sub.current_period_end),
    });
  }
  return { rows, nitro, roles, gifted: giftedSubscriptions(subscriptions), apps: apps.sort((a, b) => a.start - b.start), squad, hosting };
}
