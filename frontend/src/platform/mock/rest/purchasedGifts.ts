import { snowflake } from "@/utils/snowflake";
import type { PaymentSource } from "@/views/billing/data";
import { BOOST_FIXTURE } from "../fixtures/guildBoosts";
import { GIFT_APPLICATION_ID, giftSender, type GiftLink, type GiftPreview } from "../fixtures/gifts";
import { accounts, ME, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, HOUR, NOW, iso, sf } from "../util";
import { fail, isRecord, noContent, ok, q1, type Req, type Route } from "./core";
import { savedPaymentInitializationError } from "./paymentSources";
import { giftRewards, grantGiftReward } from "./shop";

const basic = { id: "978380684370378762", name: { default: "Nitro Basic" } };
const nitro = { id: BOOST_FIXTURE.nitroSKU, name: { default: "Nitro" } };
const month = { id: BOOST_FIXTURE.nitroMonthly, sku_id: nitro.id, name: "Nitro Monthly", interval: 1, interval_count: 1 };
const year = { id: BOOST_FIXTURE.nitroAnnual, sku_id: nitro.id, name: "Nitro Yearly", interval: 2, interval_count: 1 };
const giftPlans = [
  { ...month, price: 999 },
  { ...month, id: "642251038925127690", name: "Nitro Three Month", interval_count: 3, price: 2849 },
  { ...month, id: "944037208325619722", name: "Nitro Six Month", interval_count: 6, price: 5499 },
  { ...year, price: 9999 },
  { ...month, id: "978380692553465866", sku_id: basic.id, name: "Nitro Basic Monthly", price: 299 },
  { ...year, id: "1024422698568122368", sku_id: basic.id, name: "Nitro Basic Yearly", price: 2999 },
];
type GiftPlan = typeof giftPlans[number];
export const nitroGiftPurchase = new RegExp(`^/store/skus/(${nitro.id}|${basic.id})/purchase$`);
const mode = new URLSearchParams(globalThis.location?.search).get("gifts");

interface Gift {
  id: string;
  sku_id: string;
  sku: typeof basic;
  user_id: string;
  subscription_plan: typeof month | null;
  gift_style: number | null;
  deleted: boolean;
  consumed: boolean;
  starts_at: null;
  ends_at: string;
}

interface Recurring {
  id: string;
  type: number;
  status: number;
  canceled_at: string | null;
  current_period_start: string;
  current_period_end: string;
  items: { plan_id: string; quantity: number }[];
  gift_subscription: {
    status: number;
    recipient_user_id?: string;
    acceptance_expires_at: string;
    initial_entitlement_id?: string;
    initial_gift_code?: string;
  };
}

interface Inventory {
  gifts: Gift[];
  links: GiftLink[];
  subscriptions: Recurring[];
  purchases: Map<string, { signature: string; code: string; paymentId?: string }>;
  payments: Map<string, { gift: Gift; link: GiftLink; amount: number; source?: string }>;
  changedPlan?: string;
  failed: boolean;
  sequence: number;
}

function entitlement(n: number, plan: typeof month | null = null, style: number | null = null, created = NOW - DAY): Gift {
  const sku = plan?.sku_id === nitro.id ? nitro : basic;
  return {
    id: sf(created, n), sku_id: sku.id, sku, user_id: ME.id, subscription_plan: plan, gift_style: style,
    deleted: false, consumed: false, starts_at: null, ends_at: iso(created + 30 * DAY),
  };
}

function giftLink(gift: Gift, n: number, recurring = false): GiftLink {
  return {
    code: `OfflineGift${String(n).padStart(5, "0")}`, user: { id: ME.id }, sku_id: gift.sku_id,
    subscription_plan_id: gift.subscription_plan?.id ?? null, gift_style: gift.gift_style, uses: 0, max_uses: 1,
    gift_subscription_agreement: recurring ? { renews: true } : null, expires_at: iso(Math.min(Date.now() + DAY, Date.parse(gift.ends_at))),
  };
}

function recurring(n: number, status: number, recipient?: string, canceled = false): Recurring {
  return {
    id: sf(NOW - 12 * DAY, n), type: 5, status, canceled_at: canceled ? iso(NOW - DAY) : null,
    current_period_start: iso(NOW - 12 * DAY), current_period_end: iso(NOW + 18 * DAY),
    items: [{ plan_id: n === 3 ? "1557530423154966551" : "1557530423154966550", quantity: 1 }],
    gift_subscription: {
      status: recipient ? 2 : 1, recipient_user_id: recipient, acceptance_expires_at: iso(NOW + 22 * HOUR),
    },
  };
}

function fixture(): Inventory {
  const gifts: Gift[] = [];
  const links: GiftLink[] = [];
  const subscriptions: Recurring[] = [];
  if (accounts.primary && mode !== "empty") {
    const first = entitlement(0);
    gifts.push(first);
    links.push(giftLink(first, 1));
    if (mode === "purchased") {
      gifts.push(entitlement(1), entitlement(2, month), entitlement(3, month, 4), entitlement(4, year));
      links.push(giftLink(gifts[2], 2), giftLink(gifts[3], 3));
    } else if (mode === "recurring") {
      const initial = entitlement(1, month);
      const code = giftLink(initial, 2, true);
      const pending = recurring(1, 1);
      gifts.push(initial, entitlement(2, month));
      links.push(code);
      subscriptions.push(
        { ...pending, gift_subscription: { ...pending.gift_subscription, initial_entitlement_id: initial.id, initial_gift_code: code.code } },
        recurring(2, 1, U.nova.id), recurring(3, 1, U.milo.id, true), recurring(4, 7, U.ada.id),
      );
    }
  }
  return { gifts, links, subscriptions, purchases: new Map(), payments: new Map(), failed: mode === "failed", sequence: 10 };
}

const inventories = new WeakMap<MockState, Inventory>();
function inventory(state: MockState) {
  let value = inventories.get(state);
  if (!value) {
    value = fixture();
    inventories.set(state, value);
  }
  return value;
}

export function purchasedGiftPreview(state: MockState, code: string): GiftPreview | undefined {
  const link = inventory(state).links.find((item) => item.code === code && item.user.id === ME.id);
  if (!link || Date.parse(link.expires_at) <= Date.now()) return;
  return { ...link, user: giftSender(ME), flags: 4, redeemed: false, promotion: null };
}

export function giftCodeProduct(link: GiftLink) {
  const sku = link.sku_id === nitro.id ? nitro : basic;
  const plan = giftPlans.find((item) => item.sku_id === sku.id && item.id === link.subscription_plan_id);
  return {
    application_id: GIFT_APPLICATION_ID, store_listing: { sku: { id: sku.id, application_id: GIFT_APPLICATION_ID, name: sku.name.default } },
    subscription_plan: plan ? { id: plan.id, sku_id: plan.sku_id, interval: plan.interval, interval_count: plan.interval_count } : null,
  };
}

export function recurringGiftSubscriptions(state: MockState) {
  return inventory(state).subscriptions;
}

function giftAmount(plan: GiftPlan, state: MockState) {
  return plan.price + (mode === "nitro-price-change" && inventory(state).changedPlan === plan.id ? 100 : 0);
}

export function publishedGiftPlans(sku: string, state: MockState) {
  if (sku !== nitro.id && sku !== basic.id) return;
  return giftPlans.filter((plan) => plan.sku_id === sku).map((plan) => {
    const recurring = state.guildBoosts.plans.find((item) => item.id === plan.id);
    const price = { amount: giftAmount(plan, state), currency: "usd", exponent: 2 };
    return { ...plan, currency: "usd", tax_inclusive: false, ...recurring,
      prices: { ...recurring?.prices, "1": { country_prices: { country_code: "US", prices: [price] }, payment_source_prices: {} } } };
  });
}

function enabled(source: PaymentSource) {
  return !source.invalid && source.type !== 19 && source.payment_gateway !== 10;
}

function walletSplit(amount: number, state: MockState, gateway = 1) {
  const balance = state.paymentSources.some((source) => source.type === 19 && !source.invalid) ? state.gameCommerce.walletBalance : 0;
  const wallet = Math.min(amount, balance);
  const legs = [{ payment_gateway: 10, amount: wallet }];
  if (amount > wallet) legs.push({ payment_gateway: gateway, amount: amount - wallet });
  return legs;
}

function previewGift(req: Req, state: MockState) {
  const plan = giftPlans.find((item) => item.sku_id === req.params[0] && item.id === q1(req, "sku_subscription_plan_id"));
  if (!plan || q1(req, "gift") !== "true" || q1(req, "quantity") !== "1" || q1(req, "currency") !== "usd" ||
    !["false", "true"].includes(q1(req, "apply_wallet_balance") ?? "") || !q1(req, "load_id") || q1(req, "test_mode") === "true") {
    return fail(400, 50035, "Invalid Nitro gift preview.");
  }
  const sourceId = q1(req, "payment_source_id");
  const source = state.paymentSources.find((item) => item.id === sourceId && enabled(item));
  if (sourceId != null && !source) {
    return fail(400, 50035, "Invalid payment source.");
  }
  const amount = giftAmount(plan, state);
  if (mode === "nitro-price-change") inventory(state).changedPlan ??= plan.id;
  const apply = q1(req, "apply_wallet_balance") === "true";
  return ok({ amount, total: amount, subtotal: amount, tax: 0, tax_inclusive: false, currency: "usd", apply_wallet_balance: apply,
    payment_legs: apply ? walletSplit(amount, state, source?.payment_gateway) : undefined,
    checkout_context: { payment_sources: state.paymentSources.map((source) => ({ id: source.id, enabled: enabled(source) })) },
    invoice_items: [{ sku_id: plan.sku_id, subscription_plan_id: plan.id, quantity: 1, amount, unit_price: amount, description: plan.name }] });
}

function purchaseGift(req: Req, state: MockState) {
  const { body } = req;
  const plan = giftPlans.find((item) => item.sku_id === req.params[0] && item.id === body.sku_subscription_plan_id);
  if (!ME.verified) return fail(403, 50009, "Verify your email address before buying gifts.");
  if (!plan || body.gift !== true || body.quantity !== 1 || typeof body.apply_wallet_balance !== "boolean" || body.test_mode === true ||
    typeof body.load_id !== "string" || !body.load_id.trim() || typeof body.purchase_token !== "string" || !body.purchase_token.trim()) {
    return fail(400, 50035, "Invalid Nitro gift purchase.");
  }
  const options = body.gift_info_options;
  if (!isRecord(options) || !Array.isArray(options.reward_sku_ids)) return fail(400, 50035, "Invalid gift options.");
  const [reward, ...more] = options.reward_sku_ids;
  if (more.length || reward !== undefined && (mode !== "rewards" || !giftRewards.includes(reward) || state.shop.purchases.has(reward))) {
    return fail(400, 50035, "Invalid gift options.");
  }
  const { gift_style, recipient_id, custom_message, emoji_id, emoji_name, sound_id } = options;
  if (gift_style !== null && (typeof gift_style !== "number" || !Number.isInteger(gift_style) || gift_style < 1 || gift_style > 12) ||
    recipient_id != null && (!snowflake(recipient_id) || recipient_id === ME.id) || custom_message != null && typeof custom_message !== "string" ||
    emoji_id != null && (!snowflake(emoji_id) || emoji_name != null) || emoji_name != null && typeof emoji_name !== "string" ||
    sound_id != null && !snowflake(sound_id)) return fail(400, 50035, "Invalid gift customization.");
  if (body.expected_amount !== giftAmount(plan, state) || body.expected_currency !== "usd") return fail(400, 50035, "The gift price changed.");
  const source = state.paymentSources.find((item) => item.id === body.payment_source_id && enabled(item));
  const data = inventory(state);
  const expected = body.expected_payment_legs;
  if (expected !== undefined && (!Array.isArray(expected) || expected.some((leg) => !isRecord(leg)))) return fail(400, 50035, "Invalid payment split.");
  const signature = JSON.stringify([plan.id, body.payment_source_id, gift_style, recipient_id, custom_message, emoji_id, emoji_name, sound_id,
    body.apply_wallet_balance, expected?.map((leg) => [leg.payment_gateway, leg.amount])]);
  const receipt = data.purchases.get(body.load_id);
  if (receipt) {
    if (receipt.signature !== signature) return fail(409, 50035, "This checkout already completed.");
    return receipt.paymentId ? ok({ payment_id: receipt.paymentId }, 202) : ok({ gift_code: receipt.code });
  }
  const legs = body.apply_wallet_balance ? walletSplit(body.expected_amount, state, source?.payment_gateway) : undefined;
  const wallet = legs?.[0].amount ?? 0;
  if (legs?.length !== expected?.length || legs?.some((leg, i) => leg.amount !== expected?.[i].amount || leg.payment_gateway !== expected?.[i].payment_gateway) ||
    body.apply_wallet_balance && !wallet) {
    return fail(400, 50035, "The gift card balance changed.");
  }
  if (wallet === body.expected_amount ? body.payment_source_id != null : !source) return fail(400, 50035, "Invalid payment source.");
  if (source && (source.type !== 1 || body.payment_source_token !== undefined)) {
    const error = savedPaymentInitializationError(req, state.roleSubscriptions, source);
    if (error) return error;
  }
  if (source?.last_4 === "0002" || source?.last_4 === "3184" || source?.last_4 === "3155") return fail(400, 100054, "Payment was not authorized.");
  state.gameCommerce.walletBalance -= wallet;
  if (reward !== undefined) grantGiftReward(state, reward);
  const sequence = data.sequence++;
  const gift = entitlement(sequence, plan, gift_style, Date.now());
  const link = giftLink(gift, sequence);
  if (mode === "nitro-pending") {
    const paymentId = sf(Date.now(), 300 + sequence);
    data.payments.set(paymentId, { gift, link, amount: body.expected_amount - wallet, source: source?.id });
    data.purchases.set(body.load_id, { signature, code: link.code, paymentId });
    return ok({ payment_id: paymentId }, 202);
  }
  data.gifts.push(gift);
  data.links.push(link);
  data.purchases.set(body.load_id, { signature, code: link.code });
  return ok({ gift_code: link.code });
}

export const purchasedGiftRoutes: Route[] = [
  { method: "GET", pattern: nitroGiftPurchase, handler: previewGift },
  { method: "POST", pattern: nitroGiftPurchase, handler: purchaseGift },
  {
    method: "GET", pattern: /^\/users\/@me\/billing\/payments\/(\d+)$/,
    handler: (req, state) => {
      const id = req.params[0], data = inventory(state), entry = data.payments.get(id);
      if (!entry || entry.gift.user_id !== ME.id) return fail(404, 10003, "Unknown payment");
      if (!data.gifts.includes(entry.gift)) {
        data.gifts.push(entry.gift);
        data.links.push(entry.link);
      }
      return ok({ id, user_id: ME.id, status: 1, currency: "usd", flags: 1, amount: entry.amount, amount_refunded: 0,
        sku_id: entry.gift.sku_id, subscription_plan_id: entry.link.subscription_plan_id, payment_source_id: entry.source });
    },
  },
  {
    method: "GET", pattern: /^\/users\/@me\/entitlements\/gifts$/,
    handler: (_, state) => {
      const data = inventory(state);
      if (data.failed) {
        data.failed = false;
        return fail(503, 0, "Gift inventory unavailable.");
      }
      return ok(data.gifts);
    },
  },
  {
    method: "GET", pattern: /^\/users\/@me\/entitlements\/gift-codes$/,
    handler: (req, state) => {
      const sku = q1(req, "sku_id"), plan = q1(req, "subscription_plan_id");
      return ok(inventory(state).links.filter((link) => link.sku_id === sku && (plan == null || link.subscription_plan_id === plan)));
    },
  },
  {
    method: "POST", pattern: /^\/users\/@me\/entitlements\/gift-codes$/,
    handler: ({ body }, state) => {
      const data = inventory(state);
      const gifts = data.gifts.filter((gift) => !gift.consumed && !gift.deleted && gift.sku_id === body.sku_id && gift.gift_style === body.gift_style &&
        (gift.subscription_plan?.id ?? null) === body.subscription_plan_id && Date.parse(gift.ends_at) > Date.now());
      const count = data.links.filter((link) => link.sku_id === body.sku_id && link.subscription_plan_id === body.subscription_plan_id &&
        link.gift_style === body.gift_style && Date.parse(link.expires_at) > Date.now()).length;
      if (count >= gifts.length) return fail(400, 50035, "No gifts available.");
      const link = giftLink(gifts[0], data.sequence++);
      data.links.push(link);
      return ok(link);
    },
  },
  {
    method: "DELETE", pattern: /^\/users\/@me\/entitlements\/gift-codes\/([a-z0-9-]+)$/i,
    handler: ({ params }, state) => {
      const { links } = inventory(state);
      const i = links.findIndex((link) => link.code === params[0] && link.uses < link.max_uses &&
        !link.gift_subscription_agreement && Date.parse(link.expires_at) > Date.now());
      if (i < 0) return fail(404, 10038, "Unknown gift code.");
      links.splice(i, 1);
      return noContent();
    },
  },
];
