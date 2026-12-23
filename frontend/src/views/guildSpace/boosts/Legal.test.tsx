import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { useExperimentStore } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { BoostLegal, BoostReview } from "./Checkout";
import type { BoostCheckout } from "./checkoutData";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, isMock: false, proxied: (url: string) => url }));

function checkout(): BoostCheckout {
  const invoice = { total: 1100, subtotal: 1000, tax: 100, tax_inclusive: false, currency: "usd",
    subscription_period_start: "2026-12-17T12:00:00Z", subscription_period_end: "2027-01-17T12:00:00Z" };
  const plan = { id: "590665532894740483", sku_id: "590663762298667008", price: 500, currency: "usd", interval: 1, interval_count: 1 } as const;
  return { guildId: "guild", account: "user", sessionId: 0, required: 2, quantity: 2, slots: [], active: null, baselineSubscriptionIds: [],
    allocation: { existingSlotIds: [], baselineSlotIds: [], purchasedQuantity: 2 }, plans: [plan], plan,
    items: [{ plan_id: plan.id, quantity: 2 }], paymentSources: [{ id: "card", type: 1, payment_gateway: 1, billing_address: { country: "DE" } }],
    paymentSourceId: "card", invoice, renewal: { ...invoice }, loadId: "review" };
}
const text = (html: string) => html.replaceAll(/<[^>]*>/g, "");
function country(code: string | undefined, bucket: number, flags = 0) {
  emit("READY", { user: { id: "user", username: "Viewer" }, guilds: [], country_code: code,
    apex_experiments: { assignments: { 1: { user: { assignments: [[murmurhash3("2026-12-eea-uk-immediate-delivery-checkbox"), bucket, flags]] } } } } });
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  Object.assign(useExperimentStore.getInitialState(), useExperimentStore.getState());
}
afterEach(() => { emit("LOGOUT", null); Object.assign(useUserStore.getInitialState(), useUserStore.getState()); });

test.each([
  ["US", 0, false, false], ["DE", 0, true, false], ["GB", 0, false, false],
  ["GB", 1, true, true], ["DE", 1, true, true], [undefined, 1, false, false],
] as const)("delivery rights use READY country %s and variation %s, not the saved card country", (code, bucket, required, statutory) => {
  country(code, bucket);
  const html = text(renderToStaticMarkup(<BoostLegal checkout={checkout()} accepted={false} onChange={vi.fn()} busy={false} />));
  expect(html.includes("I agree to the immediate delivery")).toBe(required);
  expect(html.includes("14-day statutory right")).toBe(statutory);
});

test("guild eligibility alone cannot select the user statutory delivery variation", () => {
  country("GB", 1, 8);
  const html = text(renderToStaticMarkup(<BoostLegal checkout={checkout()} accepted={false} onChange={vi.fn()} busy={false} />));
  expect(html).not.toContain("14-day statutory right");
  expect(html).not.toContain("I agree to the immediate delivery");
});

test("recurring disclosure uses pre-tax plan amounts rather than offsetting credits or tax-inclusive totals", () => {
  country("US", 0);
  const review = checkout();
  review.renewal.subtotal = 900;
  review.renewal.invoice_items = [{ subscription_plan_id: review.plan.id, amount: 1000, quantity: 2 }, { subscription_plan_id: null, amount: -100, quantity: 1 }];
  const html = text(renderToStaticMarkup(<BoostLegal checkout={review} accepted onChange={vi.fn()} busy={false} />));
  expect(html).toContain("$11.00 today, then $10.00 plus applicable taxes every month starting");
});

test.each([
  ["944037355453415424", 3, "Server Boost 3 Month"],
  ["944037391444738048", 6, "Server Boost 6 Month"],
] as const)("review labels supported plan %s with its actual multi-month term", (id, count, label) => {
  country("US", 0);
  const review = checkout();
  review.plan = { ...review.plan, id, interval_count: count };
  const html = text(renderToStaticMarkup(<BoostReview checkout={review} quantity={2} busy={false} accepted onTerms={vi.fn()} onSource={vi.fn()} onCurrency={vi.fn()} onAddCard={vi.fn()} />));
  expect(html).toContain(label);
  expect(html).not.toContain("Server Boost Monthly");
  expect(html).toContain(`every ${count} months`);
});
