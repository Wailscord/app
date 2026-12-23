import { beforeEach, expect, test, vi } from "vitest";
import { t } from "@/i18n";
import { request } from "@/platform/mock";
import { mockPremiumOffer } from "@/platform/mock/fixtures/nitroSubscription";
import { BOOST_FIXTURE } from "@/platform/mock/fixtures/guildBoosts";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import type { DiscountOffer, TrialOffer } from "@/platform/native";
import { emit } from "@/stores/dispatcher";
import { boostSubscriptionRestriction } from "@/views/guildSpace/boosts/checkoutData";
import { loadNitroBilling, NitroPurchaseTransaction, prepareNitroCheckout } from "@/views/nitroOrbs/checkout";
import { planBlocked, purchaseLabel, selectablePlan, switchText } from "@/views/nitroOrbs/PlanSelect";
import { activeOffer, offerAction, offerTooltip } from "./offers";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: true, proxied: (url: string) => url }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: vi.fn() } }));

const HOUR = 3_600_000, now = Date.parse("2026-12-20T12:00:00Z");
const trial: TrialOffer = { id: "1", trial_id: "2", user_id: "9", expires_at: new Date(now + 30 * HOUR).toISOString(),
  subscription_trial: { id: "2", interval: 3, interval_count: 14, sku_id: "521847234246082599" } };
const discount: DiscountOffer = { id: "3", discount_id: "4", user_id: "9", expires_at: new Date(now + 5 * HOUR).toISOString(),
  discount: { id: "4", amount: 40, plan_ids: [BOOST_FIXTURE.nitroMonthly], user_usage_limit_interval: 3, user_usage_limit_interval_count: 1 } };

test("an offer of another account, a used one or an ended one never shows, and a discount wins", () => {
  expect(activeOffer({ user_trial_offer: trial, user_discount_offer: discount }, "9", now)).toEqual({ discount });
  expect(activeOffer({ user_trial_offer: trial }, "8", now)).toEqual({});
  expect(activeOffer({ user_trial_offer: { ...trial, redeemed_at: "2026-12-01T00:00:00Z" } }, "9", now)).toEqual({});
  expect(activeOffer({ user_trial_offer: trial }, "9", now + 31 * HOUR)).toEqual({});
});
test("the offer names its value and what is left", () => {
  expect(offerTooltip({ discount }, now)).toBe(t("0hYT6o", { hours: 5, discountPercentage: "40%" }));
  expect(offerAction({ discount })).toBe(t("bkQ4bH", { percent: 40 }));
  expect(offerAction({ discount }, "978380684370378762")).toBeUndefined();
});

beforeEach(() => {
  const session = state.createState();
  session.guildBoosts.subscriptions = []; session.guildBoosts.slots = [];
  session.paymentSources = [{ id: "1400000000000099100", type: 1, payment_gateway: 1, last_4: "4242", brand: "Offline Visa", default: true }];
  vi.stubGlobal("location", { search: "?mock&offer=trial" });
  vi.spyOn(state, "mockState").mockReturnValue(session);
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body, options) => request(method, path, query, body, options));
  emit("READY", { ...buildSnapshot(session), user: { ...ME, premium_type: 0 } });
  return () => { emit("LOGOUT", {}); vi.restoreAllMocks(); vi.unstubAllGlobals(); };
});

test("a trial starts with its own offer and costs nothing today", async () => {
  const offer = mockPremiumOffer()?.user_trial_offer ?? undefined;
  expect(offer).toBeDefined();
  const checkout = await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly, undefined, undefined, offer);
  expect(checkout.invoice.total).toBe(0);
  await new NitroPurchaseTransaction(checkout).submit(true);
  const purchase = service.request.mock.calls.find(([method, path]) => method === "POST" && path === "/users/@me/billing/subscriptions");
  expect(purchase?.[3]).toMatchObject({ trial_id: offer?.trial_id, metadata: { user_trial_offer_id: offer?.id }, expected_invoice_price: { amount: 0 } });
});

test("a subscriber can neither rebuy the current plan nor move from yearly Basic to monthly Nitro", async () => {
  await new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.basicAnnual, undefined, "978380684370378762")).submit(true);
  const billing = await loadNitroBilling();
  const plans = billing.plans.filter((plan) => plan.sku_id === "521847234246082599");
  expect(planBlocked(billing, BOOST_FIXTURE.basicAnnual)).toBe(true);
  expect(planBlocked(billing, BOOST_FIXTURE.nitroMonthly)).toBe(true);
  const chosen = plans.find((plan) => plan.id === selectablePlan(billing, plans, {}));
  expect(chosen?.interval).toBe(2);
  expect(chosen && purchaseLabel(chosen, true)).toBe(t("G0mISV"));
  const current = billing.plans.find((plan) => plan.id === BOOST_FIXTURE.basicAnnual);
  expect(current && switchText(current, "521847234246082599")).toBe(t("eB0/w9"));
});

test("boosts name the payment problem or the pending change that blocks them", () => {
  const active = { id: "1", user_id: "9", type: 1, status: 2, currency: "usd", payment_source_id: "5", payment_gateway: 1, current_period_start: "", current_period_end: "",
    items: [{ plan_id: BOOST_FIXTURE.nitroMonthly, quantity: 1 }] } as unknown as Parameters<typeof boostSubscriptionRestriction>[0];
  if (!active) throw new Error("missing fixture");
  expect(boostSubscriptionRestriction(active)).toBe(t("De4Vm6"));
  expect(boostSubscriptionRestriction({ ...active, status: 6 })).toBe(t("JakNQ8"));
  expect(boostSubscriptionRestriction({ ...active, status: 1, renewal_mutations: { items: [{ plan_id: BOOST_FIXTURE.basicMonthly, quantity: 1 }] } })).toBe(t("W/bb8f"));
});
