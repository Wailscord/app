import { itemsPrice } from "@/views/guildSpace/boosts/itemsPrice";
import { boostQuantity, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import type { InvoicePreview } from "@/views/billing/data";
import { ME } from "../fixtures/users";
import { dispatch } from "../emitter";
import { visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, noContent, notFound, ok, type Req, type Route } from "./core";
import { DAY, NOW, iso } from "../util";

function ownedSubscription(req: Req, s: MockState) {
  return s.guildBoosts.subscriptions.find((item) => item.id === req.params[0] && item.user_id === ME.id);
}

function preview(req: Req, s: MockState) {
  const subscription = ownedSubscription(req, s);
  if (!subscription) return notFound("Subscription");
  const items = (req.body.items as SubscriptionItem[] | undefined) ?? subscription.renewal_mutations?.items ?? subscription.items;
  const price = (rows: readonly SubscriptionItem[]) => itemsPrice(rows, s.guildBoosts.plans, subscription.currency).amount;
  const total = price(items);
  const invoice: InvoicePreview = { total, subtotal: total, tax: 0, tax_inclusive: false, currency: subscription.currency,
    subscription_period_start: subscription.current_period_end, subscription_period_end: iso(Date.parse(subscription.current_period_end) + 30 * DAY),
    invoice_items: items.map((item) => ({ id: item.plan_id, subscription_plan_id: item.plan_id, quantity: item.quantity,
      amount: total - price(items.map((row) => row === item ? { ...row, quantity: 0 } : row)) })) };
  return ok(invoice);
}

function update(req: Req, s: MockState) {
  const subscription = ownedSubscription(req, s);
  if (!subscription) return notFound("Subscription");
  if (subscription.status === 8) return fail(400, 100094, "Boosts cannot change while Nitro credits are active");
  const items = req.body.items as SubscriptionItem[];
  const expected = req.body.expected_renewal_price as { amount?: number } | undefined;
  if (expected?.amount !== itemsPrice(items, s.guildBoosts.plans, subscription.currency).amount) return fail(400, 50035, "The renewal price changed");
  subscription.renewal_mutations = boostQuantity(items) === boostQuantity(subscription.items) ? null : { items: structuredClone(items) };
  dispatch("USER_SUBSCRIPTION_UPDATE", subscription);
  return ok(subscription);
}

const isManagement = (req: Req, s: MockState) => req.body.payment_source_id == null && !!ownedSubscription(req, s);

export const guildBoostManagementRoutes: Route[] = [
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/preview$/, matches: (req, s) => req.body.renewal === true && isManagement(req, s), handler: preview },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: isManagement, handler: update },
  { method: "POST", pattern: /^\/users\/@me\/guilds\/premium\/subscription-slots\/(\d+)\/(cancel|uncancel)$/, handler: (req, s) => {
    const slot = s.guildBoosts.slots.find((item) => item.id === req.params[0]);
    if (!slot) return notFound("Server Boost");
    slot.canceled = req.params[1] === "cancel";
    dispatch("USER_PREMIUM_GUILD_SUBSCRIPTION_SLOT_UPDATE", slot);
    return ok(slot);
  } },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/premium\/subscriptions\/(\d+)$/, handler: (req, s) => {
    const slot = s.guildBoosts.slots.find((item) => item.premium_guild_subscription?.id === req.params[1]);
    const guild = visibleGuild(req.params[0]);
    if (!slot || !guild) return notFound("Server Boost");
    if (slot.cooldown_ends_at && Date.parse(slot.cooldown_ends_at) >= NOW) return fail(400, 50035, "This boost is on cooldown");
    slot.premium_guild_subscription = null;
    const count = Math.max(0, (guild.properties.premium_subscription_count ?? 0) - 1);
    guild.properties.premium_subscription_count = count;
    dispatch("USER_PREMIUM_GUILD_SUBSCRIPTION_SLOT_UPDATE", slot);
    dispatch("GUILD_UPDATE", { id: guild.id, premium_subscription_count: count });
    return noContent();
  } },
];
