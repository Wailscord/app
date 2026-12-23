import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { applyNitroScenario, CHURN_OFFER } from "@/platform/mock/fixtures/nitroSubscription";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { emit } from "@/stores/dispatcher";
import { cancelNitro, churnOffer, churnOfferEligible, loadNitroMembership, pauseNitro, redeemOffer, resubscribeNitro } from "./data";
import { availablePauses, boostsCanceled, gracePeriodEnd, isCanceled, pendingPlanChange, switchBlocked, type NitroSubscription } from "./model";
import { tenureProgress } from "./tenure";
import { billingInformation, boostDescription, planDescription } from "./text";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, proxied: (url: string) => url }));

const NITRO = "511651880837840896", BASIC = "978380692553465866", BOOST = "590665532894740483";
let state: mock.MockState;
const text = (node: ReactNode) => renderToStaticMarkup(<>{node}</>).replaceAll(/<[^>]+>/g, "").replaceAll("&#x27;", "'");
const writes = () => service.request.mock.calls.filter(([method, path]) => method !== "GET" && !path.endsWith("/preview")).map(([method, path, , body]) => ({ method, path, body }));
const subscription = (changes: Partial<NitroSubscription> = {}): NitroSubscription => ({ ...state.guildBoosts.subscriptions[0], ...changes });
const open = async (scenario: string | null = null) => {
  applyNitroScenario(state, scenario);
  const session = privatePanelSession(() => true);
  return { session, membership: await loadNitroMembership(session, state.guildBoosts.subscriptions[0]) };
};

beforeEach(() => {
  state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(state));
});
afterEach(() => { emit("LOGOUT", {}); vi.restoreAllMocks(); });

test("canceling keeps the boosts of an active plan and ends an unpaid one at once", async () => {
  const active = await open("boosts");
  await cancelNitro(active.session, active.membership);
  expect(writes()).toMatchObject([{ method: "PATCH", body: { items: [{ plan_id: BOOST, quantity: 2 }], expected_invoice_price: { amount: 0, currency: "usd" },
    expected_renewal_price: { amount: 998, currency: "usd" } } }]);
  service.request.mockClear();
  const pastDue = await open("pastdue");
  await cancelNitro(pastDue.session, pastDue.membership);
  expect(writes()).toMatchObject([{ method: "DELETE" }]);
});

test("pause and resubscribe send only the change Discord expects", async () => {
  const { session, membership } = await open();
  await pauseNitro(session, membership, 60);
  const canceled = await open("canceled");
  await resubscribeNitro(canceled.session, canceled.membership);
  const [pause, resubscribe] = writes().map(({ body }) => body);
  expect(pause).toMatchObject({ pause_duration: 60 });
  expect(pause).not.toHaveProperty("status");
  expect(resubscribe).toMatchObject({ status: 1, items: [{ plan_id: NITRO, quantity: 1 }] });
});

test("a lost account cannot finish a cancellation", async () => {
  const { session, membership } = await open();
  emit("LOGOUT", {}); emit("READY", buildSnapshot(state));
  await expect(cancelNitro(session, membership)).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("the discount offer is redeemed through the endpoint that matches the subscription", async () => {
  const { session, membership } = await open();
  expect(await churnOffer(session)).toMatchObject({ id: CHURN_OFFER.id });
  await redeemOffer(session, membership.subscription, CHURN_OFFER as never);
  await redeemOffer(session, { ...membership.subscription, status: 3 }, CHURN_OFFER as never);
  expect(writes().slice(1).map(({ path }) => path)).toEqual(["/users/@me/billing/user-offer/redeem",
    `/users/@me/billing/subscriptions/${membership.subscription.id}/reactivation-offers/${CHURN_OFFER.id}/redeem`]);
  expect(churnOfferEligible(subscription({ items: [{ plan_id: BASIC, quantity: 1 }] }))).toBe(false);
  expect(churnOfferEligible(subscription({ metadata: { active_discount_id: CHURN_OFFER.discount_id, active_discount_expires_at: new Date(Date.now() + 1e6).toISOString() } }))).toBe(false);
});

test("renewal changes decide what counts as canceled or pending", () => {
  const both = [{ plan_id: NITRO, quantity: 1 }, { plan_id: BOOST, quantity: 2 }];
  const nitroEnds = subscription({ items: both, renewal_mutations: { items: [{ plan_id: BOOST, quantity: 2 }] } });
  expect([isCanceled(nitroEnds), boostsCanceled(nitroEnds)]).toEqual([true, false]);
  const boostsEnd = subscription({ items: both, renewal_mutations: { items: [{ plan_id: NITRO, quantity: 1 }] } });
  expect([isCanceled(boostsEnd), boostsCanceled(boostsEnd), pendingPlanChange(boostsEnd)]).toEqual([false, true, undefined]);
  expect(switchBlocked(boostsEnd)).toEqual({ reason: "9dLQ0/" });
  const downgrade = subscription({ renewal_mutations: { items: [{ plan_id: BASIC, quantity: 1 }] } });
  expect([isCanceled(downgrade), pendingPlanChange(downgrade)]).toEqual([false, BASIC]);
  expect(switchBlocked(downgrade)).toEqual({ reason: "0rzJ4J" });
});

test("a paused subscription can only pause for longer than it already does", () => {
  const start = "2026-12-01T00:00:00Z";
  expect(availablePauses(subscription())).toEqual([30, 60, 90]);
  expect(availablePauses(subscription({ status: 8, current_period_start: start, pause_ends_at: "2026-12-31T00:00:00Z" }))).toEqual([60, 90]);
  expect(availablePauses(subscription({ status: 8, current_period_start: start, pause_ends_at: null }))).toEqual([]);
});

test("the grace period depends on who bills the subscription", () => {
  const base = { status: 2, current_period_start: "2026-12-01T00:00:00Z" };
  expect(gracePeriodEnd(subscription({ ...base, payment_source_id: null })).toISOString()).toBe("2026-12-04T00:00:00.000Z");
  expect(gracePeriodEnd(subscription(base)).toISOString()).toBe("2026-12-31T00:00:00.000Z");
  expect(gracePeriodEnd(subscription({ ...base, payment_gateway: 3 })).toISOString()).toBe("2026-12-29T00:00:00.000Z");
  expect(gracePeriodEnd(subscription({ ...base, metadata: { grace_period_expires_date: "2026-12-10T00:00:00Z" } })).toISOString()).toBe("2026-12-10T00:00:00.000Z");
});

test.each([
  ["canceled", "You have premium chat, 2x Boosts, and a Boost discount for $9.99 / Month + applicable taxes (Pending Cancellation)", "Your subscription will end on"],
  ["pastdue", "Your subscription is past due and will end on", "Please update your payment info or your subscription will end on"],
  ["paused", "You have paused your Nitro subscription until", "Your subscription is currently on pause and will automatically resume on"],
  ["external", "You have premium chat, 2x Boosts, and a Boost discount", "Please visit your Apple Subscription settings"],
])("a %s subscription explains itself", async (scenario, description, billing) => {
  const { membership } = await open(scenario);
  const { subscription, plan, renewal, openInvoice } = membership;
  expect(text(planDescription({ subscription, plan, renewal }))).toContain(description);
  expect(text(billingInformation({ subscription, renewal, openInvoice }))).toContain(billing);
});

test("the boost row separates kept boosts from pending cancellations", async () => {
  const { membership } = await open("boosts");
  const { subscription, plan, renewal } = membership;
  expect(text(boostDescription({ subscription, plan, renewal }))).toBe("2x Server Boosts - $6.98 / Month + applicable taxes");
  const partial = { ...subscription, renewal_mutations: { items: [subscription.items[0], { plan_id: BOOST, quantity: 1 }] } };
  expect(text(boostDescription({ subscription: partial, plan, renewal, unitPrice: 349 }))).toContain("1x Server Boost");
  expect(text(boostDescription({ subscription: partial, plan, renewal, unitPrice: 349 }))).toContain("(1 pending cancellation)");
});

test("a tenure milestone is reached one day after the month is complete", () => {
  const since = new Date(2026, 0, 31).getTime();
  expect(tenureProgress(since, new Date(2026, 1, 28).getTime()).earned).toBeUndefined();
  expect(tenureProgress(since, new Date(2026, 2, 1).getTime())).toMatchObject({ earned: { months: 1 }, next: { months: 3 } });
  expect(tenureProgress(since, new Date(2033, 0, 1).getTime()).next).toBeUndefined();
});
