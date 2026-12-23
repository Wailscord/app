import { expect, test } from "vitest";
import type { NitroMembership } from "./data";
import type { NitroSubscription } from "./model";
import { offerPrice, refreshedView } from "./refreshModel";

const now = Date.parse("2026-12-01T00:00:00Z");
const monthly = "511651880837840896";
const source = { id: "5", type: 1 };
function membership(extra: Partial<NitroSubscription> = {}, more: Partial<NitroMembership> = {}): NitroMembership {
  const subscription = { id: "1", type: 1, status: 1, currency: "usd", items: [{ id: "2", plan_id: monthly, quantity: 1 }], payment_source_id: "5", payment_gateway: 1,
    current_period_start: "2026-11-20T00:00:00Z", current_period_end: "2026-12-20T00:00:00Z", ...extra } as NitroSubscription;
  const invoice = { total: 999, subtotal: 999, tax: 0, tax_inclusive: true, currency: "usd", subscription_period_start: "", subscription_period_end: "", invoice_items: [] };
  return { subscription, renewal: invoice, renewalWithCredit: invoice, sources: [source], plans: [], plan: { id: monthly, prices: { 0: { country_prices: { prices: [{ amount: 999, currency: "usd" }] }, payment_source_prices: {} } } },
    ...more } as unknown as NitroMembership;
}
const view = (value: NitroMembership, primary = true, freePremium = false) => refreshedView(value, { primary, freePremium }, now);

test("an active plan, a scheduled change and an ending plan pick their own card", () => {
  expect(view(membership())).toMatchObject({ variant: "normal", canceled: false });
  expect(view(membership({ renewal_mutations: { items: [{ plan_id: "978380692553465866", quantity: 1 }] } }))).toMatchObject({ variant: "normal", next: "978380692553465866" });
  expect(view(membership({ status: 3 }))).toMatchObject({ variant: "ending", canceled: true });
  expect(view(membership({ status: 8, pause_reason: 2 }))).toMatchObject({ variant: "ending", paused: true });
  expect(view(membership({ status: 8, pause_reason: 3 }))).toMatchObject({ variant: "normal", paused: false });
  expect(view(membership({ status: 3 }), false).variant).toBe("duplicate");
});

test("payment warnings come before offers, and free or store-billed plans never ask for a card", () => {
  const unpaid = { payment_source_id: null, current_period_end: "2026-12-05T00:00:00Z" };
  expect(view(membership(unpaid)).warning?.kind).toBe("no-method");
  expect(view(membership({ ...unpaid, current_period_end: "2026-12-25T00:00:00Z" })).warning).toBeUndefined();
  expect(view(membership(unpaid), true, true).warning).toBeUndefined();
  expect(view(membership({ ...unpaid, payment_gateway: 3 })).warning).toBeUndefined();
  expect(view(membership({ status: 2 })).warning?.kind).toBe("failed");
  expect(view(membership({ status: 6 })).warning).toEqual({ kind: "hold", end: new Date("2026-12-20T00:00:00Z") });
  expect(view(membership({ status: 2 }, { discount: { percent: 30, months: 1 } })).offer).toBeUndefined();
});

test("discounts keep their kind, and a canceled plan shows none", () => {
  const discount = { percent: 30, months: 1 };
  const metadata = (id: string) => ({ metadata: { active_discount_id: id } });
  expect(view(membership(metadata("1542641936282681344"), { discount })).offer).toBe("referral-discount");
  expect(view(membership(metadata("1204865493622587392"), { discount }))).toMatchObject({ offer: "churn-discount", active: true });
  expect(view(membership(metadata("1199128659810582528"), { discount })).offer).toBe("discount");
  expect(view(membership({ ...metadata("1204865493622587392"), status: 3 }, { discount })).offer).toBeUndefined();
  expect(view(membership({ trial_ends_at: "2026-12-09T00:00:00Z" })).offer).toBe("trial");
});

test("a canceled plan offers the stored discount only while its card still works", () => {
  const ready = { discountId: "1204865493622587392", percent: 30, months: 1 };
  const offer = (value: NitroMembership, discountId = ready.discountId) => refreshedView(value, { primary: true, freePremium: false, ready: { ...ready, discountId } }, now);
  expect(offer(membership({ status: 3 }))).toMatchObject({ offer: "churn-offer", variant: "offer", percent: 30 });
  expect(offer(membership({ status: 3 }), "1503844767820152833").offer).toBeUndefined();
  expect(offer(membership({ status: 3 }, { sources: [] })).offer).toBeUndefined();
  expect(offer(membership()).offer).toBeUndefined();
});

test("the offer price is free for a trial and otherwise takes the percentage off", () => {
  const value = membership();
  expect(offerPrice(value, { ...view(value), offer: "trial" }, 999)).toBe(0);
  expect(offerPrice(value, { ...view(value), offer: "discount", percent: 30 }, 999)).toBe(699);
});
