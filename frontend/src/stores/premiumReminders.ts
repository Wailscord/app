import type { CurrentUser } from "@/discord/types";
import { externalSubscription, type PaymentSource } from "@/views/billing/data";
import { boostPlanSKU, boostSKU, type BoostSubscription } from "@/views/guildSpace/boosts/policy";
import { privatePanelSession } from "./actions/privatePanelSession";
import { defineStore } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUser } from "./user";

const DAY = 86_400_000;
const PREMIUM_APPLICATION = "521842831262875670";
const GROUP_PLAN = "1432523012455792640";
export const HAD_PREMIUM = 1 | 2 | 8;
const FREE_PREMIUM = 1 | 2;
const oneTimeMethods = new Set([3, 4, 5, 7, 9, 14, 15, 16]);
const premiumTypes: Record<string, number> = { "521846918637420545": 1, "521847234246082599": 2, "978380684370378762": 3 };
const Status = { Unpaid: 0, Active: 1, PastDue: 2, Canceled: 3 };
const NITRO = "521847234246082599";
const GIFT_WINDOW = 3 * DAY;
const giftEntitlements = new Set([3, 6]);

export interface PremiumSubscription extends BoostSubscription {
  canceled_at?: string | null;
  payment_source_id?: string | null;
  payment_gateway_subscription_id?: string | null;
  trial_id?: string | null;
  gift_expiration_context?: { gift_period_invoice_id: string; expires_at: string } | null;
  metadata?: { ended_at?: string; grace_period_expires_date?: string } | null;
}

export interface PremiumEntitlement {
  id: string;
  sku_id: string;
  type: number;
  parent_id?: string | null;
  consumed?: boolean;
  deleted?: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
}

export interface ReminderInput {
  user: CurrentUser;
  subscription?: PremiumSubscription;
  source?: PaymentSource;
  entitlements?: PremiumEntitlement[];
  covered?: boolean;
  endedAt?: number;
  giftInvoice?: string;
}

export type ReminderKind = "giftEnding" | "uncancel" | "missingPayment" | "pastDueInvalid" | "pastDueMissing" | "pastDueOneTime" | "reactivate";
export interface Reminder { kind: ReminderKind; premiumType?: number; days: number; until: number }

const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0);
const premiumItem = (sub: PremiumSubscription) => sub.items.find((item) => {
  const sku = boostPlanSKU(item.plan_id);
  return sku != null && sku !== boostSKU;
});

export function giftWindow({ user, subscription: sub }: ReminderInput): { start: number; end: number } | undefined {
  if (!sub || user.premium_type !== 2 || (user.flags ?? 0) & FREE_PREMIUM || sub.status !== Status.Active && sub.status !== Status.Canceled) return;
  if (sub.payment_source_id != null || sub.payment_gateway != null || sub.payment_gateway_subscription_id != null || sub.trial_id != null ||
    sub.renewal_mutations != null) return;
  const plan = premiumItem(sub);
  if (!plan || boostPlanSKU(plan.plan_id) !== NITRO) return;
  const end = Date.parse(sub.current_period_end);
  return { start: end - GIFT_WINDOW, end };
}

function giftEnding(input: ReminderInput, now: number): Reminder[] {
  const { giftInvoice, entitlements = [] } = input, window = giftWindow(input);
  if (!giftInvoice || !window || now < window.start || now >= window.end) return [];
  const { end } = window;
  const extended = entitlements.some((row) => row.sku_id === NITRO && row.parent_id != null && giftEntitlements.has(row.type) && !row.consumed && !row.deleted &&
    (row.starts_at == null || Date.parse(row.starts_at) <= end) && (row.ends_at == null || Date.parse(row.ends_at) >= end) && BigInt(row.id) > BigInt(giftInvoice));
  return extended ? [] : [{ kind: "giftEnding", premiumType: 2, days: Math.trunc((end - startOfDay(now)) / DAY), until: end }];
}

function renewal({ user, subscription: sub, source, covered }: ReminderInput, now: number): Reminder[] {
  if (!sub || (user.flags ?? 0) & FREE_PREMIUM || externalSubscription(sub.payment_gateway)) return [];
  const end = Date.parse(sub.current_period_end), start = Date.parse(sub.current_period_start);
  if (end <= now) return [];
  const days = Math.trunc((end - startOfDay(now)) / DAY);
  const plan = premiumItem(sub);
  const premiumType = plan && premiumTypes[boostPlanSKU(plan.plan_id) ?? ""];
  const reminders: Reminder[] = [];
  const add = (kind: ReminderKind, until = end, count = days) => reminders.push({ kind, premiumType, days: count, until });
  const canceledDays = sub.canceled_at == null ? Infinity : (now - Date.parse(sub.canceled_at)) / DAY;
  if (sub.status === Status.Canceled && days <= 7 && user.premium_type === 2 && !(Math.trunc(canceledDays) <= 1)) add("uncancel");
  const window = Math.trunc((end - startOfDay(start)) / DAY) > 14 ? 7 : 2;
  if (sub.status !== Status.PastDue) {
    if (days <= window && sub.payment_source_id === null && covered === false) add("missingPayment");
    return reminders;
  }
  if (source?.invalid) add("pastDueInvalid");
  if (sub.payment_source_id === null) add("pastDueMissing");
  if (source && oneTimeMethods.has(source.type)) {
    const grace = sub.metadata?.grace_period_expires_date;
    add("pastDueOneTime", grace ? Date.parse(grace) : start + 30 * DAY, Math.trunc((now - start) / DAY));
  }
  return reminders;
}

export function premiumReminders(input: ReminderInput, now = Date.now()): Reminder[] {
  const reminders = [...giftEnding(input, now), ...renewal(input, now)];
  const { endedAt, user } = input;
  if (endedAt != null && !user.premium_type && now > endedAt + 4 * DAY && now < endedAt + 11 * DAY) {
    reminders.push({ kind: "reactivate", days: 0, until: 0 });
  }
  return reminders;
}

type Loaded = Omit<ReminderInput, "user">;
export const usePremiumReminders = defineStore(() => ({ v: 0, account: undefined as string | undefined, loaded: {} as Loaded }));

async function readRenewal(session: ReturnType<typeof privatePanelSession>): Promise<Loaded> {
  const rows = await session.request<PremiumSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined,
    { sync_level: ["2"], with_gift_subscription: ["true"] });
  const subscription = rows.find((row) => row.user_id === session.account && row.type === 1 && row.status !== Status.Unpaid &&
    !row.items.some((item) => item.plan_id === GROUP_PLAN));
  if (!subscription) return {};
  if (subscription.payment_source_id == null) {
    const plan = premiumItem(subscription);
    const entitlements = await session.request<PremiumEntitlement[]>("GET",
      `/users/@me/applications/${PREMIUM_APPLICATION}/entitlements`, undefined, { exclude_consumed: ["true"] });
    return { subscription, entitlements, covered: !plan || entitlements.some((row) => !row.consumed && row.sku_id === boostPlanSKU(plan.plan_id)) };
  }
  if (subscription.status !== Status.PastDue) return { subscription };
  const sources = await session.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources");
  return { subscription, source: sources.find((row) => row.id === subscription.payment_source_id) };
}

async function readEnded(session: ReturnType<typeof privatePanelSession>): Promise<Loaded> {
  const [recent] = await session.request<PremiumSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined,
    { include_inactive: ["true"], limit: ["2"], exclude_unpaid_statuses: ["true"], subscription_type: ["1"] });
  const ended = recent && premiumItem(recent) ? Date.parse(recent.metadata?.ended_at ?? "") : NaN;
  return Number.isNaN(ended) ? {} : { endedAt: ended };
}

function createRequestGate() {
  let current: string | undefined, generation = 0, settled = false;
  return {
    async run(key: string, load: () => Promise<void>) {
      const now = useLurkingStore.getState().generation;
      if (key === current && (settled || generation === now)) return;
      current = key;
      generation = now;
      settled = false;
      let interrupted = false;
      try {
        await load();
      } catch (error) {
        interrupted = error instanceof DOMException && error.name === "AbortError";
        throw error;
      } finally {
        if (current === key && generation === now) settled = !interrupted;
      }
    },
    reset() { current = undefined; },
  };
}
const reminderGate = createRequestGate(), giftGate = createRequestGate();

export async function loadPremiumReminders() {
  const user = getCurrentUser();
  if (!user) return;
  const paid = (user.premium_type ?? 0) > 0;
  const lapsed = user.premium_type !== 2 && ((user.purchased_flags ?? 0) & HAD_PREMIUM) !== 0;
  if (!paid && !lapsed) return;
  await reminderGate.run(user.id, async () => {
    usePremiumReminders.setState({ account: user.id, loaded: {} });
    const session = privatePanelSession(() => true);
    const loaded = await Promise.all([paid ? readRenewal(session) : {}, lapsed ? readEnded(session) : {}]);
    session.assertCurrent();
    usePremiumReminders.setState({ loaded: Object.assign({}, ...loaded) });
  });
}

export async function loadGiftEnding() {
  const { account, loaded: { subscription } } = usePremiumReminders.getState();
  if (!subscription || account !== getCurrentUser()?.id) return;
  await giftGate.run(`${subscription.id}:${subscription.current_period_end}`, async () => {
    const rows = await privatePanelSession(() => true).request<PremiumSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined,
      { include_gift_expiration_context: ["true"], subscription_type: ["1"] });
    const context = rows.find((row) => row.id === subscription.id)?.gift_expiration_context;
    if (!context || Date.parse(context.expires_at) !== Date.parse(subscription.current_period_end)) return;
    usePremiumReminders.setState(({ loaded }) => ({ loaded: { ...loaded, giftInvoice: context.gift_period_invoice_id } }));
  });
}

on("LOGOUT", () => {
  reminderGate.reset();
  giftGate.reset();
  usePremiumReminders.setState({ account: undefined, loaded: {} });
});
