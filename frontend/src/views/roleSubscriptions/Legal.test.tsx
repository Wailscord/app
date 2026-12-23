import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { useUserStore } from "@/stores/user";
import { useExperimentStore } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { SubscriptionCheckout } from "../billing/SubscriptionCheckout";
import { SubscriptionLegal } from "../billing/SubscriptionLegal";
import { requiresImmediateDelivery } from "../billing/data";
import type { RoleCheckout } from "./data";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, isMock: false, proxied: (url: string) => url }));
vi.mock("@/components/common", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/common")>(),
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <section>{children}<footer>{footer}</footer></section>,
}));

function checkout(): RoleCheckout {
  const invoice = { total: 1100, subtotal: 1000, tax: 100, tax_inclusive: false, currency: "usd",
    subscription_period_start: "2026-12-17T12:00:00Z", subscription_period_end: "2027-01-17T12:00:00Z" };
  return {
    account: "1", guildId: "10", groupId: "20", active: null, loadId: "review",
    listing: { id: "21", application_id: "22", name: "Supporter", description: "Member benefits", published: true, role_id: "23",
      subscription_plans: [{ id: "30", sku_id: "31", price: 1000, currency: "usd", interval: 1, interval_count: 1 }], role_benefits: { benefits: [] } },
    paymentSources: [{ id: "80", type: 1, payment_gateway: 1, brand: "Visa", last_4: "4242", billing_address: { country: "US" } }],
    paymentSourceId: "80", invoice, renewal: { ...invoice },
  };
}

const plain = (html: string) => html.replaceAll(/<[^>]*>/g, "");
const experiment = "2026-12-eea-uk-immediate-delivery-checkbox";
function session(country: string | undefined, bucket: number, userId = "1") {
  emit("READY", { user: { id: userId, username: "Viewer" }, guilds: [], country_code: country,
    apex_experiments: { assignments: { 1: { [userId]: { assignments: [[murmurhash3(experiment), bucket, 0]] } } } } });
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  Object.assign(useExperimentStore.getInitialState(), useExperimentStore.getState());
}
function review(initial = checkout()) {
  return renderToStaticMarkup(<SubscriptionCheckout initial={initial} guildName="Lounge" onClose={() => undefined} onChanged={() => undefined} />);
}
afterEach(() => {
  emit("LOGOUT", null);
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  vi.useRealTimers();
});

test("ordinary legal copy states today's tax-inclusive charge, renewal interval and actual destinations", () => {
  const html = renderToStaticMarkup(<SubscriptionLegal checkout={checkout()} />);
  expect(plain(html)).toContain("$11.00 today, then $10.00 plus applicable taxes every month starting");
  expect(plain(html)).not.toContain("reminder before your trial ends");
  expect(html).toContain('href="https://discord.com/terms/paid-services-terms"');
  expect(html).toContain('href="https://dis.gd/contact"');
  expect(html).toContain('href="https://support.discord.com/hc/en-us/articles/360017693772"');
});

test("renewal legal price sums recurring plan items and excludes tax and non-plan adjustments", () => {
  const initial = checkout();
  initial.renewal.total = 1375;
  initial.renewal.subtotal = 1250;
  initial.renewal.tax = 125;
  initial.renewal.invoice_items = [
    { subscription_plan_id: "30", amount: 1000, quantity: 1 },
    { subscription_plan_id: "40", amount: 500, quantity: 1 },
    { subscription_plan_id: null, amount: -250, quantity: 1 },
  ];
  expect(plain(renderToStaticMarkup(<SubscriptionLegal checkout={initial} />))).toContain("$15.00 plus applicable taxes");
  initial.renewal.invoice_items.shift();
  expect(plain(renderToStaticMarkup(<SubscriptionLegal checkout={initial} />))).toContain("$12.50 plus applicable taxes");
});

test("trial legal copy discloses the free charge, trial end and reminder rather than ordinary renewal copy", () => {
  const initial = checkout();
  initial.trial = { id: "trial", interval: 1, interval_count: 1 };
  initial.invoice.total = 0;
  const text = plain(renderToStaticMarkup(<SubscriptionLegal checkout={initial} />));
  expect(text).toContain("$0.00 today. When your trial ends on");
  expect(text).toContain("January 17, 2027");
  expect(text).toContain("$10.00 plus applicable taxes every month");
  expect(text).toContain("reminder before your trial ends");
});

test.each([
  [3, 7, "2026-12-17T12:00:00Z", "December 24, 2026", "1 week"],
  [1, 2, "2026-12-31T12:00:00Z", "February 28, 2027", "2 months"],
  [2, 2, "2024-02-29T12:00:00Z", "February 28, 2026", "2 years"],
] as const)("multi-period trial %s/%s discloses the free duration and calendar-clamped end", (interval, count, now, end, duration) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(now));
  const initial = checkout();
  initial.trial = { id: "trial", interval, interval_count: count };
  initial.invoice.total = 0;
  const text = plain(renderToStaticMarkup(<SubscriptionLegal checkout={initial} />));
  expect(text).toContain(`$0.00 today, and $0.00 for ${duration}`);
  expect(text).toContain(end);
  expect(text).toContain("$10.00 plus applicable taxes every month");
  expect(text).toContain("reminder before your trial ends");
});

test.each([
  [1, 1, "every month"], [2, 1, "every year"], [3, 7, "every 7 days"], [1, 3, "every 3 months"],
] as const)("legal renewal uses native interval %s with count %s", (interval, count, expected) => {
  const initial = checkout();
  initial.listing.subscription_plans[0].interval = interval;
  initial.listing.subscription_plans[0].interval_count = count;
  expect(plain(renderToStaticMarkup(<SubscriptionLegal checkout={initial} />))).toContain(expected);
});

test.each([
  [7, "Discord can’t refund purchases made with a Paysafecard."],
  [4, "A refund must be claimed within 8 weeks"],
])("saved method type %s retains its captured payment rights disclosure", (type, expected) => {
  const initial = checkout();
  initial.paymentSources[0].type = type;
  expect(plain(renderToStaticMarkup(<SubscriptionLegal checkout={initial} />))).toContain(expected);
});

test.each([
  ["DE", false, true], ["IS", false, true], ["NO", false, true], ["EL", false, true],
  ["CH", true, false], ["US", false, false], ["GB", false, false], ["GB", true, true],
])("delivery consent eligibility for %s with UK variation %s is %s", (country, includeUK, expected) => {
  expect(requiresImmediateDelivery(country, includeUK)).toBe(expected);
});

test.each([
  ["DE", 0, true, false], ["US", 0, false, false], ["GB", 0, false, false],
  ["GB", 1, true, true], ["DE", 1, true, true], [undefined, 1, false, false],
])("checkout gates delivery by READY country %s and actual bucket %s", (country, bucket, required, statutory) => {
  session(country, bucket);
  const initial = checkout();
  initial.paymentSources[0].billing_address = { country: country === "DE" ? "US" : "DE" };
  const html = review(initial);
  expect(plain(html).includes("I agree to the immediate delivery")).toBe(required);
  expect(plain(html).includes("14-day statutory right")).toBe(statutory);
  const purchase = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].find((match) => plain(match[2]) === "Subscribe");
  expect(purchase).toBeDefined();
  expect(purchase?.[1].includes("disabled")).toBe(required);
});

test("a fresh account cannot inherit the prior account's country or UK delivery variation", () => {
  session("GB", 1);
  expect(plain(review())).toContain("14-day statutory right");
  emit("LOGOUT", null);
  session(undefined, -1, "2");
  const initial = checkout();
  initial.account = "2";
  const html = review(initial);
  expect(plain(html)).not.toContain("I agree to the immediate delivery");
  expect(plain(html)).not.toContain("14-day statutory right");
});
