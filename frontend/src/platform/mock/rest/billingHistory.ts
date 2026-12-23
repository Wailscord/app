import type { Receipt } from "@/stores/actions/billingHistory";
import type { PaymentSource } from "@/views/billing/data";
import { compareIds } from "@/utils/snowflake";
import { GAME_COMMERCE_FIXTURE, gameCommerceApplication } from "../fixtures/gameCommerce";
import { G } from "../fixtures/guilds";
import { DAYLIGHT_PRODUCT } from "../fixtures/roleSubscriptions";
import type { MockState } from "../state";
import { DAY, NOW, iso, sf } from "../util";
import { fail, isRecord, notFound, ok, q1, type Req, type Route } from "./core";

const help = { eligible: true, window: { days: 14, days_since_purchase: 1 } };

function receipt(source: PaymentSource | undefined, days: number, patch: Partial<Receipt> & { total: number; description: string }): Receipt {
  const at = NOW - days * DAY, id = sf(at, 40), currency = patch.currency ?? "usd";
  const payment = { id, amount: patch.total, currency, status: 1, payment_gateway: 1, payment_source: source };
  return { id, created_at: iso(at), currency, status: 2, tax: 0, subtotal: patch.total, net: patch.total, amount_refunded: 0, payments: [payment], ...patch };
}

function receipts(s: MockState): Receipt[] {
  const card = s.paymentSources.find((source) => source.type === 1);
  const { applicationId, skuId } = GAME_COMMERCE_FIXTURE;
  const game = { id: applicationId, name: gameCommerceApplication.name, icon: null };
  const lantern = { id: skuId, name: "Moon Lantern", application: game };
  const recent = [
    receipt(card, 1, { icon: 2, description: "Nitro Basic Monthly", is_gift: true, total: 299, refund: { policy: 2, ...help } }),
    receipt(card, 3, { icon: 4, description: "Moon Lantern", sku: lantern, total: 499, game_item: { status: 5 }, refund: { policy: 5, eligible: false } }),
    receipt(card, 6, { icon: 5, description: DAYLIGHT_PRODUCT.name, total: 500, has_invoice_url: true, has_refund_invoice_urls: true,
      guild_product: { guild_id: G.lounge.id, listing_id: DAYLIGHT_PRODUCT.id }, sku: { id: "1400000000000007012", name: DAYLIGHT_PRODUCT.name, application: { ...game, guild_id: G.lounge.id } } }),
    receipt(card, 12, { icon: 1, description: "Nitro Monthly", total: 999, tax: 80, subtotal: 919,
      subscription: { type: 1, plans: [{ plan_id: "511651880837840896", quantity: 1 }], interval: 1 }, refund: { policy: 1, eligible: false, window: { days: 5, days_since_purchase: 12 } } }),
    receipt(card, 20, { icon: 3, description: "Moonlit Frame", currency: "discord_orb", total: 1200,
      payments: [{ id: sf(NOW - 20 * DAY, 40), amount: 1200, currency: "discord_orb", status: 1, payment_gateway: 8 }] }),
    receipt(card, 25, { icon: 3, description: "Starlight Decoration", total: 799, net: 0, amount_refunded: 799, status: 6 }),
  ];
  const months = Array.from({ length: 30 }, (_, index) => receipt(card, 42 + index * 30, { icon: 1, description: "Nitro Monthly", total: 999,
    subscription: { type: 1, plans: [{ plan_id: "511651880837840896", quantity: 1 }], interval: 1 } }));
  return [...recent, ...months];
}

function updateSource(req: Req, s: MockState) {
  const source = s.paymentSources.find((row) => row.id === req.params[0]);
  if (!source) return notFound("Mock payment source");
  const { billing_address: address, expires_month: month, expires_year: year } = req.body;
  if (!isRecord(address) || !address.line_1) return fail(400, 50035, "Enter a complete mock billing address");
  if (req.body.default === true) for (const row of s.paymentSources) row.default = false;
  Object.assign(source, { billing_address: address, default: req.body.default === true }, month ? { expires_month: month, expires_year: year } : {});
  return ok(source);
}

export const billingHistoryRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/labs$/, handler: () => ok([]) },
  { method: "GET", pattern: /^\/users\/@me\/billing\/history$/, handler: (req, s) => {
    const before = q1(req, "before"), limit = Number(q1(req, "limit") ?? 30);
    const rows = receipts(s).filter((row) => !before || compareIds(row.id, before) < 0);
    const page = rows.slice(0, limit);
    return ok({ receipts: page, cursor: rows.length > limit ? page.at(-1)?.id : null });
  } },
  { method: "GET", pattern: /^\/users\/@me\/billing\/invoice\/breakdown$/, handler: () =>
    ok({ invoiceLink: "https://payments.example.invalid/invoice", refundInvoiceLinks: ["https://payments.example.invalid/credit-note"] }) },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/payment-sources\/(\d+)$/, handler: updateSource },
  { method: "DELETE", pattern: /^\/users\/@me\/billing\/payment-sources\/(\d+)$/, handler: (req, s) => {
    s.paymentSources = s.paymentSources.filter((row) => row.id !== req.params[0]);
    return ok(null, 204);
  } },
];
