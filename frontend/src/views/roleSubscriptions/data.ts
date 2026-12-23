import { getLocale, t } from "@/i18n";
import { billingAccess, billingError, externalSubscription, purchaseFields, type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "../billing/data";
import { getMember } from "@/stores/member";
import { getCurrentUserId } from "@/stores/user";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { prepareSavedPayment } from "../billing/provider";
import { monetizationEnabled } from "../../utils/monetizationEnabled";

export interface StoreAsset { id: string; application_id?: string; mime_type?: string }
export interface SubscriptionBenefit { ref_type: 1 | 2; ref_id?: string; name: string; description: string; emoji_id?: string; emoji_name?: string }
export interface RoleListing {
  archived?: boolean;
  id: string; application_id: string; name: string; description: string; published: boolean; soft_deleted?: boolean;
  role_id: string; image_asset?: StoreAsset | null; subscription_plans: SubscriptionPlan[];
  role_benefits: { benefits: SubscriptionBenefit[] };
  preview_image?: string;
}
export interface ListingGroup { id: string; subscription_listings: RoleListing[]; benefit_channels?: { id: string; name: string; type: number }[] }
export interface RoleTrial { id: string; active_trial?: { id: string; interval: 1 | 2 | 3; interval_count: number }; max_num_active_trial_users?: number | null; num_active_trial_users?: number }
export interface RoleSubscription {
  id: string; type: number; status: number; currency: string; payment_source_id?: string | null; payment_gateway?: number;
  current_period_start: string; current_period_end: string; trial_ends_at?: string | null;
  items: { id?: string; plan_id: string; quantity: number }[];
  renewal_mutations?: { items: { id?: string; plan_id: string; quantity: number }[] } | null;
}
export interface RoleCatalog {
  groups: ListingGroup[]; settings: { description?: string; cover_image_asset?: StoreAsset | null };
  trials: RoleTrial[]; subscriptions: RoleSubscription[]; restrictions: string[];
}
export interface RoleCheckout {
  account: string; guildId: string; listing: RoleListing; groupId: string; active: RoleSubscription | null;
  paymentSources: PaymentSource[]; paymentSourceId: string | null; trial?: RoleTrial["active_trial"]; reviewWarning?: string;
  invoice: InvoicePreview; renewal: InvoicePreview; loadId: string;
}

export async function loadRoleSubscriptions(guildId: string, account: string): Promise<RoleCatalog> {
  const guild = billingAccess(guildId, account);
  const base = `/guilds/${guildId}/role-subscriptions`;
  const [groups, settings, trials, subscriptions, restrictions] = await Promise.all([
    api<ListingGroup[]>("GET", `${base}/group-listings`, undefined, { include_soft_deleted: ["true"] }),
    api<RoleCatalog["settings"]>("GET", `${base}/settings`),
    api<RoleTrial[]>("GET", `${base}/trials`),
    api<RoleSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, { with_gift_subscription: ["true"] }),
    guild.features.includes("CREATOR_MONETIZABLE_RESTRICTED")
      ? api<{ restrictions?: string[] }>("GET", `/guilds/${guildId}/creator-monetization/restrictions`).then((result) => result.restrictions ?? [])
      : Promise.resolve([]),
  ]);
  billingAccess(guildId, account);
  return { groups, settings, trials, subscriptions, restrictions };
}

export function activeRoleSubscription(group: ListingGroup, subscriptions: RoleSubscription[], now = Date.now()): RoleSubscription | null {
  const plans = new Set(group.subscription_listings.flatMap((listing) => listing.subscription_plans.map((plan) => plan.id)));
  return subscriptions.find((subscription) => {
    const end = Date.parse(subscription.current_period_end);
    return subscription.type === 2 && subscription.status !== 4 &&
      !(subscription.status === 3 && Number.isFinite(end) && end > 0 && end <= now) && subscription.items.some((item) => plans.has(item.plan_id));
  }) ?? null;
}

export function rolePurchaseRestriction(guildId: string, active: RoleSubscription | null, planId: string): string | null {
  if (getMember(guildId, getCurrentUserId() ?? "")?.pending) return t("pQK5ho");
  if (active?.renewal_mutations?.items.length) return active.renewal_mutations.items[0].plan_id === planId
    ? t("UlBRTl", { changeDate: new Intl.DateTimeFormat(getLocale(), { month: "short", day: "2-digit", year: "numeric" }).format(new Date(active.current_period_end)) }) : t("ePFYOS");
  if (active?.trial_ends_at && Date.parse(active.trial_ends_at) > Date.now()) return t("0lPoT2");
  if (externalSubscription(active?.payment_gateway)) return t("cEMaCt");
  return null;
}

export function rolePeriod(plan: Pick<SubscriptionPlan, "interval" | "interval_count">): string {
  return t(plan.interval === 1 ? "zuN545" : plan.interval === 2 ? "cuSp8Q" : "3rUmPQ", { count: plan.interval_count });
}

export function roleTrialPeriod(plan: Pick<SubscriptionPlan, "interval" | "interval_count">, capitalize = true): string {
  if (plan.interval === 3) {
    if (plan.interval_count > 0 && plan.interval_count % 7 === 0) return t(capitalize ? "iVZYyl" : "EmoBD2", { weeks: plan.interval_count / 7 });
    return t(capitalize ? "jzH70Z" : "k2UNz+", { days: plan.interval_count });
  }
  return plan.interval === 1 ? t(capitalize ? "erUSmA" : "kridzK", { months: plan.interval_count }) : t(capitalize ? "IfYQVC" : "PClsrw", { years: plan.interval_count });
}

async function previewCheckout(checkout: Omit<RoleCheckout, "invoice" | "renewal">): Promise<RoleCheckout> {
  billingAccess(checkout.guildId, checkout.account);
  const body = { items: [{ plan_id: checkout.listing.subscription_plans[0].id, quantity: 1 }],
    payment_source_id: checkout.paymentSourceId, currency: checkout.listing.subscription_plans[0].currency,
    trial_id: checkout.trial?.id, apply_entitlements: false, load_id: checkout.loadId };
  const path = checkout.active ? `/users/@me/billing/subscriptions/${checkout.active.id}/preview` : "/users/@me/billing/subscriptions/preview";
  const [invoice, renewal] = await Promise.all([
    api<InvoicePreview>(checkout.active ? "PATCH" : "POST", path, body),
    api<InvoicePreview>(checkout.active ? "PATCH" : "POST", path, { ...body, renewal: true }),
  ]);
  billingAccess(checkout.guildId, checkout.account);
  return { ...checkout, invoice, renewal };
}

export async function prepareRoleCheckout(guildId: string, account: string, listingId: string): Promise<RoleCheckout> {
  const catalog = await loadRoleSubscriptions(guildId, account);
  const guild = billingAccess(guildId, account);
  const group = catalog.groups.find((group) => group.subscription_listings.some((listing) => listing.id === listingId));
  const listing = group?.subscription_listings.find((listing) => listing.id === listingId);
  if (!monetizationEnabled(guild) || catalog.restrictions.includes("NEW_PURCHASES_DISABLED") || !listing?.published || listing.soft_deleted || !group) throw new Error(t("teWe5G"));
  const active = activeRoleSubscription(group, catalog.subscriptions);
  const restriction = rolePurchaseRestriction(guildId, active, listing.subscription_plans[0].id);
  if (restriction) throw new Error(restriction);
  const paymentSources = await api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources");
  let eligibleTrial: RoleTrial["active_trial"];
  let reviewWarning: string | undefined;
  const trial = catalog.trials.find((trial) => trial.id === listingId)?.active_trial;
  if (trial && !active) {
    const eligibility = await api<{ is_eligible: boolean }>("GET", `/guilds/${guildId}/role-subscriptions/subscription-listings/${listingId}/trial/${trial.id}/eligibility`);
    if (eligibility.is_eligible) eligibleTrial = trial;
    else reviewWarning = t("vuvsK5");
  }
  billingAccess(guildId, account);
  const paymentSource = paymentSources.find((source) => source.id === active?.payment_source_id && !source.invalid) ??
    paymentSources.find((source) => source.default && !source.invalid) ?? paymentSources.find((source) => !source.invalid);
  return previewCheckout({ account, guildId, groupId: group.id, listing, active, paymentSources, paymentSourceId: paymentSource?.id ?? null, trial: eligibleTrial, reviewWarning, loadId: crypto.randomUUID() });
}

export async function selectRolePaymentSource(checkout: RoleCheckout, paymentSourceId: string, newSource?: PaymentSource): Promise<RoleCheckout> {
  const paymentSources = newSource ? [...checkout.paymentSources, newSource] : checkout.paymentSources;
  const source = paymentSources.find((source) => source.id === paymentSourceId);
  if (!source || source.invalid) throw new Error(t("Tdb5qb"));
  return previewCheckout({ ...checkout, paymentSourceId, paymentSources });
}

export class RolePriceChanged extends Error {
  constructor(readonly checkout: RoleCheckout) { super(t("UqJCz6")); }
}
const purchasing = new Set<string>();

export async function purchaseRoleSubscription(checkout: RoleCheckout, acceptedTerms: boolean, onSubmitting?: () => void): Promise<RoleSubscription> {
  billingAccess(checkout.guildId, checkout.account);
  if (!acceptedTerms) throw new Error(t("XdvBLS"));
  const lock = `${checkout.account}:${checkout.guildId}`;
  if (purchasing.has(lock)) throw new Error(t("pfChQr"));
  purchasing.add(lock);
  try {
    const current = await prepareRoleCheckout(checkout.guildId, checkout.account, checkout.listing.id);
    const fresh = checkout.paymentSourceId ? await selectRolePaymentSource(current, checkout.paymentSourceId) : current;
    if (current.active?.id !== checkout.active?.id || fresh.listing.subscription_plans[0].id !== checkout.listing.subscription_plans[0].id ||
      fresh.listing.name !== checkout.listing.name || fresh.invoice.total !== checkout.invoice.total || fresh.invoice.currency !== checkout.invoice.currency ||
      fresh.renewal.total !== checkout.renewal.total || fresh.renewal.currency !== checkout.renewal.currency || fresh.trial?.id !== checkout.trial?.id) throw new RolePriceChanged(fresh);
    const source = fresh.paymentSources.find((source) => source.id === fresh.paymentSourceId);
    if (fresh.invoice.total > 0 && !source) throw new Error(t("iA5vA1"));
    if (source && fresh.invoice.checkout_context?.payment_sources?.find((item) => item.id === source.id)?.enabled === false) throw new Error(t("Tdb5qb"));
    const paymentOptions = await prepareSavedPayment(checkout.guildId, checkout.account, source, fresh.active != null);
    billingAccess(checkout.guildId, checkout.account);
    const body = { items: [{ plan_id: fresh.listing.subscription_plans[0].id, quantity: 1 }], payment_source_id: source?.id ?? null,
      ...paymentOptions, currency: fresh.invoice.currency, trial_id: fresh.trial?.id, ...purchaseFields(),
      load_id: fresh.loadId, expected_invoice_price: { amount: fresh.invoice.total, currency: fresh.invoice.currency },
      expected_renewal_price: fresh.invoice.checkout_context?.available_plans?.find((plan) => plan.id === fresh.listing.subscription_plans[0].id)?.price ??
        { amount: fresh.listing.subscription_plans[0].price, currency: fresh.invoice.currency } };
    onSubmitting?.();
    return await api<RoleSubscription>(fresh.active ? "PATCH" : "POST", fresh.active ? `/users/@me/billing/subscriptions/${fresh.active.id}` : "/users/@me/billing/subscriptions", body);
  } finally { purchasing.delete(lock); }
}

export async function undoRoleTierChange(guildId: string, account: string, subscription: RoleSubscription): Promise<void> {
  billingAccess(guildId, account);
  const catalog = await loadRoleSubscriptions(guildId, account);
  const current = catalog.subscriptions.find((item) => item.id === subscription.id);
  if (!current?.renewal_mutations) return;
  const plans = catalog.groups.flatMap((group) => group.subscription_listings.flatMap((listing) => listing.subscription_plans));
  const amount = current.items.reduce((total, item) => {
    const plan = plans.find((plan) => plan.id === item.plan_id);
    if (!plan) throw new Error(t("teWe5G"));
    return total + plan.price * item.quantity;
  }, 0);
  billingAccess(guildId, account);
  await api("PATCH", `/users/@me/billing/subscriptions/${subscription.id}`, { items: current.items,
    expected_invoice_price: { amount: 0, currency: subscription.currency }, expected_renewal_price: { amount, currency: subscription.currency } });
}

export function roleCheckoutError(error: unknown): string {
  return error instanceof DiscordAPIError || error instanceof Error ? billingError(error) : t("ZF3EfP");
}
