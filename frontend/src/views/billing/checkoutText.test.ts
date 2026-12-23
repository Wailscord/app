import { expect, test } from "vitest";
import { planCurrencies } from "./data";
import { giftSaving } from "./gifting/NitroGift";
import { renewalDiscount, renewalRows } from "./invoiceItems";
import { summaryLines, summarySavings, type SummaryLine } from "./OrderSummary";

const item: SummaryLine = { id: "plan", label: "Nitro", amount: 999 };
const tax = (amount: number): SummaryLine => ({ id: "tax", kind: "tax", label: "Tax", amount });

test("a single price is not repeated, but its tax is shown", () => {
  expect(summaryLines([item, tax(0)])).toEqual([]);
  expect(summaryLines([item, tax(210)])).toEqual([tax(210)]);
  const discount: SummaryLine = { id: "off", kind: "discount", label: "Discount", amount: -300 };
  expect(summaryLines([item, discount, tax(0)])).toEqual([item, discount]);
});

test("savings add up and a net charge is not a saving", () => {
  const line = (kind: SummaryLine["kind"], amount: number): SummaryLine => ({ id: `${kind}${amount}`, kind, label: "", amount });
  expect(summarySavings([item, line("discount", -300), line("discount", -200)])).toEqual({ amount: 500, adjusted: false });
  expect(summarySavings([item, line("adjustment", -300), line("adjustment", 400)])).toBeUndefined();
});

test("a yearly gift is compared with twelve monthly ones in the same currency", () => {
  const plan = (months: number, amount: number, currency = "usd") => ({ id: `${months}`, sku: "521847234246082599" as const, months, amount, currency });
  expect(giftSaving(plan(12, 9999), plan(1, 999))).toBe(16);
  expect(giftSaving(plan(1, 999), plan(1, 999))).toBe(0);
  expect(giftSaving(plan(12, 9999, "eur"), plan(1, 999))).toBe(0);
});

test("a one-period discount is over at the next renewal, a longer one lowers it until its end", () => {
  const plan = { id: "511651880837840896", sku_id: "521847234246082599", price: 999, currency: "usd", interval: 1 as const, interval_count: 1 };
  const renewal = { total: 699, subtotal: 699, tax: 0, tax_inclusive: true, currency: "usd", subscription_period_start: "2026-02-01T00:00:00Z", subscription_period_end: "2026-03-01T00:00:00Z",
    invoice_items: [{ subscription_plan_id: plan.id, subscription_plan_price: 999, amount: 699, quantity: 1, discounts: [{ type: 1, amount: 300, discount_id: "7" }] }] };
  const offer = (count: number) => ({ id: "1", user_id: "2", discount_id: "7", applied_at: "2026-01-31T12:00:00Z",
    discount: { id: "7", amount: 30, plan_ids: [plan.id], user_usage_limit_interval: 1 as const, user_usage_limit_interval_count: count } });
  expect(renewalRows(renewal, [plan], undefined, offer(1))[0].value).toContain("9.99");
  expect(renewalRows(renewal, [plan], undefined, offer(3))[0].value).toContain("6.99");
  expect(renewalDiscount(renewal.invoice_items[0], offer(1))).toEqual({});
  expect(renewalDiscount(renewal.invoice_items[0], offer(3))?.ends?.getMonth()).toBe(3);
  expect(renewalDiscount(renewal.invoice_items[0], { ...offer(3), discount_id: "8" })).toBeUndefined();
});

test("the invoice decides the currencies, then the payment method, then the country", () => {
  const prices = { "0": { country_prices: { prices: [{ currency: "usd" }, { currency: "eur" }] }, payment_source_prices: { "5": [{ currency: "brl" }] } } };
  expect(planCurrencies(["gbp"], { prices }, "5")).toEqual(["gbp"]);
  expect(planCurrencies([], { prices }, "5")).toEqual(["brl"]);
  expect(planCurrencies(undefined, { prices }, "6")).toEqual(["usd", "eur"]);
});
