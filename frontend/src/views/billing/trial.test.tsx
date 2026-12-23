import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { DMS } from "@/platform/mock/fixtures/dms";
import { BOOST_FIXTURE } from "@/platform/mock/fixtures/guildBoosts";
import { ME, U } from "@/platform/mock/fixtures/users";
import { request as routeRequest } from "@/platform/mock";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { shareTrials, trialAllowance, trialCandidates, trialSelection, watchTrial } from "@/stores/actions/referrals";
import { emit } from "@/stores/dispatcher";
import { getMessage } from "@/stores/message";
import { select } from "@/stores/selected";
import { MessageType, messageText, snapshotMessage } from "../chat/constants";
import { trialExpiration } from "../chat/message/system/PremiumReferral";
import { privateOffer } from "../chat/message/system/privateOffer";
import { NitroPurchaseTransaction, prepareNitroCheckout } from "../nitroOrbs/checkout";
import { SubscriptionLegal } from "./SubscriptionLegal";
import { referralProgram, referralProgress } from "./referralProgram";
import { pendingSubscription, SubscriptionPurchase } from "./subscriptionSettlement";
import { prepareTrial, TrialPriceChanged, trialReceipt, type TrialReceipt } from "./trial";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, NativeEvents: {}, isMock: true, proxied: (s: string) => s }));
const writes = () => service.request.mock.calls.filter(([method, path]) => method === "POST" && (path.endsWith("/subscriptions") || /\/referrals\/\d+$/.test(path)));
const now = Date.parse("2027-01-08T15:00:00Z");
const day = 86400_000;
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function open(mode = "new") {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  vi.stubGlobal("location", { search: `?mock&gifts=trial-${mode}` });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  const state = mock.createState(), refs = state.referrals;
  assert(refs);
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  const request = async (...args: Parameters<typeof routeRequest>) => routeRequest(...args);
  service.request.mockReset().mockImplementation(request);
  const row = state.messages.get(DMS.nova.id)?.at(-1);
  assert(row);
  emit("READY", { ...buildSnapshot(state), cached_messages: { [DMS.nova.id]: [row] } });
  select(null, DMS.nova.id);
  const message = getMessage(DMS.nova.id, row.id);
  assert(message);
  const offer = privateOffer(message, DMS.nova, MessageType.PREMIUM_REFERRAL);
  assert(offer);
  const wire = refs.offers.get(offer.id);
  assert(wire);
  const session = privatePanelSession(offer.current);
  return { session, state, refs, message, offer, request, wire };
}

test("only the original DM resolves an offer, once for concurrent viewers and again after a matching gateway update", async () => {
  const { offer, message } = open();
  const off = watchTrial(offer), off2 = watchTrial(offer);
  off?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  off2?.();
  expect(watchTrial(offer)).toBeUndefined();
  emit("BILLING_REFERRAL_TRIAL_OFFER_UPDATE", { user_trial_offer_id: offer.id, recipient_id: U.kai.id });
  expect(watchTrial(offer)).toBeUndefined();
  emit("BILLING_REFERRAL_TRIAL_OFFER_UPDATE", { user_trial_offer_id: offer.id, recipient_id: ME.id });
  const done = watchTrial(offer);
  await new Promise((resolve) => setTimeout(resolve, 0));
  done?.();
  expect(service.request.mock.calls.filter(([, path]) => path === `/referrals/${offer.id}`)).toHaveLength(2);
  expect(messageText(message, "copy")).toBe("");
  expect(messageText(message, "summary")).toBe("");
  const snapshot = snapshotMessage(message, message);
  expect(snapshot.content).toBe("");
  expect(privateOffer(snapshot, DMS.nova, MessageType.PREMIUM_REFERRAL)).toBeUndefined();
  expect(privateOffer(message, DMS.lena, MessageType.PREMIUM_REFERRAL)).toBeUndefined();
});

test.each([[2 * day, "2 days"], [day, "24 hours"], [60 * 60_000, "1 hour"], [120_000, "2 minutes"], [0, "Expired"]] as const)("trial boundary at %i ms: %s", (left, expected) => {
  const { offer } = open();
  expect(trialExpiration({ ...offer, expires: now + left, redeemed: false }, now)).toContain(expected);
  expect(trialExpiration({ ...offer, expires: now + left, redeemed: true, ends: now + day }, now)).toContain("Trial expires");
});

test.each(["sent", "mismatch", "unknown", "expired", "redeemed", "subscriber", "unverified", "different trial", "specific friend", "other user", "expired session"])("%s cannot initiate a trial", async (mode) => {
  const { session, offer, wire } = open(mode);
  if (mode === "different trial") Object.assign(wire, { trial_id: "9" });
  if (mode === "specific friend") wire.referrer_id = U.kai.id;
  if (mode === "other user") wire.user_id = U.kai.id;
  if (mode === "expired session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  await expect(prepareTrial(session, offer)).rejects.toThrow();
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});

test.each([BOOST_FIXTURE.nitroMonthly, BOOST_FIXTURE.nitroAnnual])("only a reviewed zero-dollar trial for %s creates the renewal", async (plan) => {
  const { session, offer } = open();
  const quote = await prepareTrial(session, offer, plan);
  const legal = renderToStaticMarkup(<SubscriptionLegal checkout={quote} />);
  expect(legal).toContain("Start Trial");
  expect(legal).toContain("2 weeks");
  expect(legal).toContain(plan === BOOST_FIXTURE.nitroMonthly ? "$9.99" : "$99.99");
  const purchase = new SubscriptionPurchase(quote);
  await expect(purchase.submit(false)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
  const first = purchase.submit(true);
  await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
  await first;
  expect(purchase.state).toBe("complete");
  expect(writes()).toHaveLength(1);
  expect(writes()[0][3]).toMatchObject({ trial_id: "1073698058383917056", metadata: { user_trial_offer_id: offer.id },
    items: [{ plan_id: plan, quantity: 1 }], expected_invoice_price: { amount: 0, currency: "usd" },
    expected_renewal_price: { amount: plan === BOOST_FIXTURE.nitroMonthly ? 999 : 9999, currency: "usd" } });
  const sub = purchase.subscription as TrialReceipt;
  expect(trialReceipt(quote, { ...sub, user_id: U.kai.id })).toBe(false);
  expect(trialReceipt(quote, { ...sub, trial_id: "9" })).toBe(false);
  expect(trialReceipt(quote, { ...sub, payment_source_id: "9" })).toBe(false);
  expect(trialReceipt(quote, { ...sub, trial_ends_at: new Date(now + day).toISOString() })).toBe(false);
  await expect(prepareTrial(session, offer)).rejects.toThrow();
});

test.each(["debit", "short", "foreign", "disabled", "source", "changed", "expired", "redeemed", "channel", "sign-out"])("%s invalidates the consented review before POST", async (mode) => {
  const { session, offer, request, wire, state } = open();
  const quote = await prepareTrial(session, offer);
  if (mode === "channel") select(null, DMS.lena.id);
  if (mode === "sign-out") emit("LOGOUT", null);
  if (mode === "redeemed") wire.redeemed_at = new Date(now).toISOString();
  if (mode === "expired") wire.expires_at = new Date(now).toISOString();
  if (mode === "source") {
    const source = state.paymentSources.find((s) => s.id === quote.paymentSourceId);
    assert(source);
    Object.assign(source, { last_4: "0000" });
  }
  if (mode === "changed") {
    const plan = state.guildBoosts.plans.find((row) => row.id === quote.plan.id);
    assert(plan?.prices);
    plan.price++;
    plan.prices[0].country_prices.prices[0].amount++;
  }
  service.request.mockImplementation(async (...args: Parameters<typeof request>) => {
    const response = await request(...args);
    if (!args[1].endsWith("/preview")) return response;
    const invoice = response.body as typeof quote.invoice;
    if (mode === "debit" && !invoice.total) invoice.total = 1;
    if (mode === "short") invoice.subscription_period_end = new Date(now + day).toISOString();
    if (mode === "foreign") {
      assert(invoice.invoice_items);
      invoice.invoice_items[0].subscription_plan_id = "42";
    }
    if (mode === "disabled") invoice.checkout_context?.payment_sources?.forEach((row) => { row.enabled = false; });
    return response;
  });
  const purchase = new SubscriptionPurchase(quote);
  const submit = Promise.resolve().then(() => purchase.submit(true));
  if (mode === "changed") await expect(submit).rejects.toBeInstanceOf(TrialPriceChanged);
  else await expect(submit).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test.each([false, true])("a paid Nitro order and a referral cannot overlap (paid first: %s)", async (paidFirst) => {
  const { session, offer } = open();
  const paid = new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly));
  const free = new SubscriptionPurchase(await prepareTrial(session, offer));
  const first = paidFirst ? paid : free, second = paidFirst ? free : paid;
  const task = first.submit(true);
  await expect(second.submit(true)).rejects.toThrow();
  await task;
  expect(writes()).toHaveLength(1);
  expect(writes()[0][3].trial_id).toBe(paidFirst ? undefined : "1073698058383917056");
});

test("a decline does not consume the offer and a pending authorization cannot be submitted twice", async () => {
  const { session, state, wire, offer } = open();
  const card = state.paymentSources.find((source) => source.type === 1 && !source.invalid);
  assert(card);
  card.last_4 = "0002";
  const purchase = new SubscriptionPurchase(await prepareTrial(session, offer, undefined, card.id));
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(purchase.state).toBe("review");
  expect(wire.redeemed_at).toBeNull();
  card.last_4 = "4242";
  state.programRewards.pendingSettlement = true;
  const pending = new SubscriptionPurchase(await prepareTrial(session, offer, undefined, card.id));
  await pending.submit(true);
  expect(pending.state).toBe("pending");
  await expect(pending.submit(true)).rejects.toThrow();
  expect(writes()).toHaveLength(2);
  expect(wire.redeemed_at).toBeNull();
});

test("a lost subscription response is reconciled by reading the matching receipt, never purchasing twice", async () => {
  const { session, offer, request } = open();
  const quote = await prepareTrial(session, offer);
  service.request.mockImplementation(async (...args: Parameters<typeof request>) => {
    const response = await request(...args);
    if (args[0] === "POST" && args[1].endsWith("/subscriptions")) throw new Error("connection lost");
    return response;
  });
  const purchase = new SubscriptionPurchase(quote);
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(pendingSubscription(quote)).toBe(purchase);
  await purchase.verify();
  expect(purchase.state).toBe("complete");
  expect(writes()).toHaveLength(1);
});

test.each(["badge only", "unverified", "foreign", "gift", "boost", "trial", "discount", "ended", "two plans", "incomplete trial"])(
  "the referral launcher excludes %s without querying recipients", async (mode) => {
    const { state, session } = open("sent");
    const sub = state.guildBoosts.subscriptions[0];
    switch (mode) {
      case "badge only": emit("USER_UPDATE", { id: ME.id, premium_state: null }); break;
      case "unverified": emit("USER_UPDATE", { id: ME.id, verified: false }); break;
      case "foreign": sub.user_id = U.kai.id; break;
      case "gift": Object.assign(sub, { gift_subscription: true }); break;
      case "boost": sub.items[0].plan_id = BOOST_FIXTURE.monthly; break;
      case "trial": Object.assign(sub, { trial_ends_at: new Date(now + day).toISOString() }); break;
      case "incomplete trial": Object.assign(sub, { trial_id: "8" }); break;
      case "discount": Object.assign(sub, { metadata: { active_discount_expires_at: new Date(now).toISOString() } }); break;
      case "ended": sub.status = 4; break;
      case "two plans": state.guildBoosts.subscriptions.push({ ...sub, id: "2" }); break;
    }
    expect(await referralProgram(session)).toBeUndefined();
    if (mode === "unverified" || mode === "badge only") expect(service.request).not.toHaveBeenCalled();
    expect(service.request.mock.calls.some(([, path]) => path.includes("/referrals/"))).toBe(false);
  });

test.each(["monthly", "annual", "external"])("discount notices require a first-party monthly subscription: %s", async (mode) => {
  const { state, session, refs } = open("sent");
  const sub = state.guildBoosts.subscriptions[0];
  if (mode === "annual") sub.items[0].plan_id = BOOST_FIXTURE.nitroAnnual;
  if (mode === "external") sub.payment_gateway = 3;
  Object.assign(sub, { trial_ends_at: new Date(now - 1).toISOString(), metadata: { active_discount_expires_at: new Date(now - 1).toISOString() } });
  const plan = await referralProgram(session);
  assert(plan);
  refs.statuses.set(U.nova.id, 4);
  const allowance = await trialAllowance(session);
  const notice = referralProgress(allowance, plan.monthly, 4, false);
  expect(notice.title).toBe(mode === "monthly" ? "/JJ9I5" : "USo4s7");
  expect(notice.reward).toBe(mode === "monthly" ? "discount" : null);
  expect(referralProgress(allowance, plan.monthly, 2, true).reward).toBeNull();
});

test("a conversion opens the Orbs shop without claiming a reward; settings can still send reminders", async () => {
  const { session, refs } = open("remind");
  const before = await trialAllowance(session);
  expect(referralProgress(before, true, 1, false)).toMatchObject({ spend: false, granted: 0, disabled: true });
  expect(referralProgress(before, true, 1, true)).toMatchObject({ action: "SY9tyI", disabled: false, reward: null });
  refs.statuses.set(U.nova.id, 3);
  expect(referralProgress(await trialAllowance(session), true, 3, false)).toMatchObject({ spend: true, granted: 0, disabled: false });
  refs.statuses.set(U.nova.id, 4);
  expect(referralProgress(await trialAllowance(session), true, 3, false)).toMatchObject({ granted: 1, redeemed: 2, action: "iw5Ccc" });
  expect(writes()).toHaveLength(0);
});

test.each(["self", "duplicate", "foreign status", "over cap"])("malformed referral ledger %s cannot surface friend information", async (mode) => {
  const { session } = open("sent");
  const sent = mode === "self" ? [ME.id] : mode === "duplicate" ? [U.kai.id, U.kai.id] : mode === "over cap" ? [U.nova.id, U.kai.id, U.lena.id, U.ada.id] : [U.kai.id];
  service.request.mockResolvedValueOnce({ status: 200, body: { sent_user_ids: sent, referrals_remaining: 1, has_eligible_friends: true,
    recipient_status: mode === "foreign status" ? { [U.lena.id]: 2 } : {} } });
  await expect(trialAllowance(session)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test("sender can resend a pending trial and send two new ones, with partial success and no duplicate recipient", async () => {
  const { session, refs } = open("mixed");
  const allowance = await trialAllowance(session);
  expect(allowance.remaining).toBe(2);
  const page = await trialCandidates(session, allowance, "", 0);
  expect(page.next).toBe(3);
  const next = await trialCandidates(session, allowance, "", 3);
  expect(next.rows.some((row) => row.user.id === U.nova.id)).toBe(false);
  expect(trialSelection(allowance, [U.nova.id, U.lena.id, U.kai.id])).toBe(true);
  expect(trialSelection(allowance, [U.lena.id, U.kai.id, U.ada.id])).toBe(false);
  expect(trialSelection(allowance, [U.kai.id, U.kai.id])).toBe(false);
  const picks = [U.nova, U.kai, U.lena].map((user) => ({ user, eligible: true }));
  const pending = shareTrials(session, allowance, picks);
  await expect(shareTrials(session, allowance, picks)).rejects.toThrow();
  expect((await pending).map((row) => row.sent)).toEqual([true, false, true]);
  expect(refs.statuses.has(U.kai.id)).toBe(false);
  expect((await trialAllowance(session)).remaining).toBe(1);
  expect(writes().map((row) => row[1])).toEqual(picks.map(({ user }) => `/users/@me/referrals/${user.id}`));
});

test("reminders cannot re-target redeemed, newly blocked or no longer pending recipients", async () => {
  const { session, refs } = open("remind");
  const allowance = await trialAllowance(session);
  const page = await trialCandidates(session, allowance, "", 0);
  expect(page.rows.find((row) => row.user.id === U.kai.id)?.eligible).toBe(false);
  const pick = { user: U.nova, eligible: true };
  refs.statuses.set(U.nova.id, 1);
  await expect(shareTrials(session, allowance, [pick])).rejects.toThrow();
  refs.statuses.set(U.nova.id, 2);
  emit("RELATIONSHIP_ADD", { id: U.nova.id, type: 2 });
  await expect(shareTrials(session, allowance, [pick])).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});
