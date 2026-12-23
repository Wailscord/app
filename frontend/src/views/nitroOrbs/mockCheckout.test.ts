import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { BOOST_FIXTURE } from "@/platform/mock/fixtures/guildBoosts";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { basicSKU, NitroPurchaseTransaction, prepareNitroCheckout } from "./checkout";
import { isDowngrade } from "./NitroReceipt";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, proxied: (url: string) => url }));
beforeEach(() => {
  const session = state.createState();
  session.guildBoosts.subscriptions = []; session.guildBoosts.slots = [];
  session.paymentSources = [{ id: "1400000000000099100", type: 1, payment_gateway: 1, last_4: "4242", brand: "Offline Visa", default: true }];
  vi.spyOn(state, "mockState").mockReturnValue(session);
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body, options) => request(method, path, query, body, options));
  const snapshot = buildSnapshot(session);
  emit("READY", { ...snapshot, user: { ...ME, premium_type: 0 } });
});
afterEach(() => { emit("LOGOUT", {}); vi.restoreAllMocks(); });

test.each([[BOOST_FIXTURE.basicMonthly, 299], [BOOST_FIXTURE.basicAnnual, 2999]] as const)("Basic %s holds its tier and renewal through review and reconfirmation", async (plan, amount) => {
  const session = state.mockState();
  await expect(prepareNitroCheckout(plan)).rejects.toThrow();
  await expect(prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly, undefined, basicSKU)).rejects.toThrow();
  const reviewed = await prepareNitroCheckout(plan, undefined, basicSKU);
  expect(reviewed.renewal.subtotal).toBe(amount);
  expect(session.guildBoosts.subscriptions).toEqual([]);
  const transaction = new NitroPurchaseTransaction(reviewed);
  await transaction.submit(true);
  expect(transaction.state).toBe("complete");
  expect(session.guildBoosts.subscriptions).toMatchObject([{ items: [{ plan_id: plan, quantity: 1 }], entitlements: [{ sku_id: basicSKU }] }]);
});

test("a move from Nitro to Basic is priced as a plan change of the same subscription", async () => {
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly));
  await purchase.submit(true);
  const change = await prepareNitroCheckout(BOOST_FIXTURE.basicMonthly, undefined, basicSKU);
  expect(change.active?.id).toBe(state.mockState().guildBoosts.subscriptions[0].id);
  expect(isDowngrade(change)).toBe(true);
  expect(isDowngrade(purchase.checkout)).toBe(false);
});

test("offline Nitro confirmation stores one authoritative subscription without manufacturing an Orb drop", async () => {
  const session = state.mockState(), balance = session.orbs.balance;
  const transaction = new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly));
  await transaction.submit(true);
  expect(transaction.state).toBe("complete");
  expect(session.guildBoosts.subscriptions).toEqual([expect.objectContaining({ type: 1, status: 1, items: [{ plan_id: BOOST_FIXTURE.nitroMonthly, quantity: 1 }] })]);
  expect(session.programRewards.rewards).toEqual([]);
  expect(session.orbs.balance).toBe(balance);
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(session.guildBoosts.subscriptions).toHaveLength(1);
});
test("restarting a canceled Nitro subscription explicitly activates the same paid period without an additional charge", async () => {
  const session = state.mockState();
  const first = new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly));
  await first.submit(true);
  const subscription = session.guildBoosts.subscriptions[0];
  subscription.status = 3;
  const checkout = await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly);
  expect(checkout.invoice.total).toBe(0);
  const restart = new NitroPurchaseTransaction(checkout);
  await restart.submit(true);
  expect(restart.state).toBe("complete");
  expect(session.guildBoosts.subscriptions).toEqual([expect.objectContaining({ id: subscription.id, status: 1, current_period_end: subscription.current_period_end })]);
  expect(session.programRewards.rewards).toEqual([]);
});
test("offline native authentication completes its pending subscription once and never directly credits Orbs", async () => {
  const session = state.mockState(), balance = session.orbs.balance;
  session.paymentSources[0].last_4 = "3155";
  const transaction = new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly));
  await transaction.submit(true);
  expect(transaction.state).toBe("complete");
  expect(session.programRewards.pendingPayments.size).toBe(0);
  expect(session.guildBoosts.subscriptions).toHaveLength(1);
  expect(session.orbs.balance).toBe(balance);
});
test("declined and failed authentication cards do not create an offline Nitro subscription or award", async () => {
  const session = state.mockState(), balance = session.orbs.balance;
  for (const card of ["0002", "3184"]) {
    session.paymentSources[0].last_4 = card;
    const transaction = new NitroPurchaseTransaction(await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly));
    await expect(transaction.submit(true)).rejects.toThrow();
    expect(transaction.state).toBe("review");
    expect(session.guildBoosts.subscriptions).toEqual([]);
    expect(session.programRewards.rewards).toEqual([]);
    expect(session.orbs.balance).toBe(balance);
  }
});
test("an unresolved offline settlement keeps the purchase pending and blocks another financial submission", async () => {
  const session = state.mockState();
  session.programRewards.pendingSettlement = true;
  const checkout = await prepareNitroCheckout(BOOST_FIXTURE.nitroMonthly), transaction = new NitroPurchaseTransaction(checkout);
  await transaction.submit(true);
  expect(transaction.state).toBe("pending");
  await expect(transaction.verify()).rejects.toThrow();
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  expect(session.guildBoosts.subscriptions).toEqual([]);
  expect(session.programRewards.pendingPayments.size).toBe(1);
});
