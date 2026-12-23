import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { ROLE_SUBSCRIPTION_FIXTURE } from "@/platform/mock/fixtures/roleSubscriptions";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { MessageType } from "@/views/chat/constants";
import { loadRoleSubscriptions, prepareRoleCheckout, purchaseRoleSubscription, selectRolePaymentSource, undoRoleTierChange } from "./data";
import { authenticatePayment } from "../billing/provider";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, proxied: (url: string) => url }));
const guildId = G.lounge.id;
let restoreRoles: { member: (typeof G.lounge.members)[number]; roles: string[] }[];

beforeEach(() => {
  const session = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(session);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(session));
  emit("GUILD_UPDATE", { id: guildId, features: ["CREATOR_MONETIZABLE"] });
  restoreRoles = G.lounge.members.map((member) => ({ member, roles: [...member.roles] }));
});
afterEach(() => { for (const { member, roles } of restoreRoles) member.roles = roles; emit("LOGOUT", {}); vi.restoreAllMocks(); });

test("mock purchases create a stored subscription and a genuine role system row, and tier changes can be undone", async () => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter);
  const purchased = await purchaseRoleSubscription(checkout, true);
  expect((await loadRoleSubscriptions(guildId, ME.id)).subscriptions).toContainEqual(purchased);
  expect(state.mockState().messages.get(G.lounge.ch.general)?.at(-1)).toMatchObject({
    type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, author: { id: ME.id },
    role_subscription_data: { role_subscription_listing_id: ROLE_SUBSCRIPTION_FIXTURE.supporter, tier_name: "Supporter", total_months_subscribed: 1 },
  });
  const change = await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.contributor);
  expect(change.invoice.total).toBe(0);
  expect(change.renewal.total).toBe(2750);
  expect(change.invoice.subscription_period_end).toBe(purchased.current_period_end);
  const scheduled = await purchaseRoleSubscription(change, true);
  expect(scheduled.items).toEqual([{ plan_id: ROLE_SUBSCRIPTION_FIXTURE.supporterPlan, quantity: 1 }]);
  expect(scheduled.renewal_mutations?.items).toEqual([{ plan_id: ROLE_SUBSCRIPTION_FIXTURE.contributorPlan, quantity: 1 }]);
  await undoRoleTierChange(guildId, ME.id, scheduled);
  const subscription = (await loadRoleSubscriptions(guildId, ME.id)).subscriptions.find((item) => item.id === purchased.id);
  expect(subscription?.renewal_mutations).toBeNull();
});

test("a declined mock card never creates membership or a success row", async () => {
  const session = state.mockState();
  const before = session.messages.get(G.lounge.ch.general)?.at(-1)?.id;
  session.paymentSources.push({ id: "1400000000000000991", type: 1, payment_gateway: 1, last_4: "0002", brand: "Mock declined Visa" });
  const checkout = await selectRolePaymentSource(await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter), "1400000000000000991");
  await expect(purchaseRoleSubscription(checkout, true)).rejects.toMatchObject({ code: 100054 });
  expect(session.roleSubscriptions.subscriptions).toEqual([]);
  expect(session.messages.get(G.lounge.ch.general)?.at(-1)?.id).toBe(before);
});

test("mock authentication creates membership only when the pending processor challenge is actually completed", async () => {
  const session = state.mockState();
  const source = { id: "1400000000000000992", type: 1, payment_gateway: 1, last_4: "3155", brand: "Mock authentication Visa" };
  session.paymentSources.push(source);
  const checkout = await selectRolePaymentSource(await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter), source.id);
  await expect(purchaseRoleSubscription(checkout, true)).rejects.toMatchObject({ code: 100047 });
  expect(session.roleSubscriptions.subscriptions).toEqual([]);
  const paymentId = session.roleSubscriptions.pendingPayments.keys().next().value;
  if (!paymentId) throw new Error("Missing processor challenge");
  expect(await authenticatePayment(guildId, ME.id, paymentId, source)).toBe("authenticated");
  expect(session.roleSubscriptions.subscriptions[0].items).toEqual([{ plan_id: ROLE_SUBSCRIPTION_FIXTURE.supporterPlan, quantity: 1 }]);
  expect(session.roleSubscriptions.pendingPayments.size).toBe(0);
  await expect(authenticatePayment(guildId, ME.id, paymentId, source)).rejects.toMatchObject({ status: 404 });
});

test("failed authentication never grants membership and a working card can retry the purchase", async () => {
  const session = state.mockState();
  const before = session.messages.get(G.lounge.ch.general)?.at(-1)?.id;
  const source = { id: "1400000000000000993", type: 1, payment_gateway: 1, last_4: "3184", brand: "Mock failed authentication Visa" };
  session.paymentSources.push(source);
  const checkout = await selectRolePaymentSource(await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter), source.id);
  await expect(purchaseRoleSubscription(checkout, true)).rejects.toMatchObject({ code: 100047 });
  const paymentId = session.roleSubscriptions.pendingPayments.keys().next().value;
  if (!paymentId) throw new Error("Missing processor challenge");
  await expect(authenticatePayment(guildId, ME.id, paymentId, source)).rejects.toThrow();
  expect(session.roleSubscriptions.subscriptions).toEqual([]);
  expect(session.roleSubscriptions.pendingPayments.size).toBe(0);
  expect(session.messages.get(G.lounge.ch.general)?.at(-1)?.id).toBe(before);
  const retry = await selectRolePaymentSource(checkout, ROLE_SUBSCRIPTION_FIXTURE.paymentSource);
  const purchased = await purchaseRoleSubscription(retry, true);
  expect(session.roleSubscriptions.subscriptions).toContainEqual(purchased);
});

test("eligible trials preview no charge today while keeping the paid renewal explicit", async () => {
  const catalog = state.mockState().roleSubscriptions.catalogs.get(guildId);
  if (!catalog) throw new Error("Missing role subscription catalog");
  catalog.trials.push({ id: ROLE_SUBSCRIPTION_FIXTURE.supporter, active_trial: { id: "1400000000000000777", interval: 3, interval_count: 7 } });
  const checkout = await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter);
  expect(checkout.invoice.total).toBe(0);
  expect(checkout.renewal.total).toBe(1100);
  const subscription = await purchaseRoleSubscription(checkout, true);
  expect(subscription.trial_ends_at).toBe(subscription.current_period_end);
  expect(Date.parse(subscription.current_period_end) - Date.parse(subscription.current_period_start)).toBe(604800000);
});

test.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21])("saved method %s purchases only after the required provider initialization", async (type) => {
  const session = state.mockState();
  const source = { id: "1400000000000000555", type, payment_gateway: [7, 8, 9, 10, 12, 13, 17].includes(type) ? 5 : type === 2 || type === 11 ? 2 : 1,
    default: true, bank: "bank_123", email: "payer@example.invalid", pix: { tax_id: "mock-tax-id" },
    billing_address: { name: "Subscriber", line_1: "Test Street", city: "Test City", postal_code: "12345", country: type === 20 ? "BR" : "DE" } };
  session.paymentSources = [source];
  const checkout = await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter);
  const subscription = await purchaseRoleSubscription(checkout, true);
  expect(subscription.status).toBe(1);
  expect(session.roleSubscriptions.subscriptions[0].payment_source_id).toBe(source.id);
  const purchase = service.request.mock.calls.find(([method, path]) => method === "POST" && path === "/users/@me/billing/subscriptions");
  expect(purchase?.[3]).toHaveProperty("gateway_checkout_context", null);
  if ([3, 4, 5, 14, 15, 16, 20].includes(type)) expect(session.roleSubscriptions.paymentMethods.size).toBe(1);
  else expect(session.roleSubscriptions.paymentMethods.size).toBe(0);
});

test.each([3, 4, 5, 7, 9, 14, 15, 16])("saved method %s initializes return state when changing an existing tier", async (type) => {
  await purchaseRoleSubscription(await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter), true);
  const session = state.mockState();
  session.paymentSources = [{ id: "1400000000000000555", type, payment_gateway: type === 7 || type === 9 ? 5 : 1,
    default: true, bank: "bank_123", email: "payer@example.invalid",
    billing_address: { name: "Subscriber", line_1: "Test Street", city: "Test City", postal_code: "12345", country: "DE" } }];
  const updated = await purchaseRoleSubscription(await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.contributor), true);
  expect(updated.renewal_mutations?.items).toEqual([{ plan_id: ROLE_SUBSCRIPTION_FIXTURE.contributorPlan, quantity: 1 }]);
  expect(session.roleSubscriptions.popupBridges.size).toBe(1);
});

test("unissued provider tokens cannot create a mock subscription", async () => {
  const session = state.mockState();
  session.paymentSources = [{ id: "1400000000000000555", type: 5, payment_gateway: 1, default: true, bank: "bank_123" }];
  const checkout = await prepareRoleCheckout(guildId, ME.id, ROLE_SUBSCRIPTION_FIXTURE.supporter);
  const response = request("POST", "/users/@me/billing/subscriptions", null, {
    items: [{ plan_id: ROLE_SUBSCRIPTION_FIXTURE.supporterPlan, quantity: 1 }], payment_source_id: "1400000000000000555",
    payment_source_token: "pm_unissued", expected_invoice_price: { amount: checkout.invoice.total, currency: checkout.invoice.currency },
    expected_renewal_price: { amount: 1000, currency: "usd" },
  });
  expect(response).toMatchObject({ status: 400, body: { message: "Invalid payment source token" } });
  expect(session.roleSubscriptions.subscriptions).toEqual([]);
});

test("mock card saving rejects unknown provider tokens and invalid billing details", () => {
  const sources = structuredClone(state.mockState().paymentSources);
  expect(request("POST", "/users/@me/billing/payment-sources", null, { payment_gateway: 1, token: "unconfirmed" }).status).toBe(400);
  expect(request("POST", "/users/@me/billing/payment-sources/validate-billing-address", null, { billing_address: { name: "" } }).status).toBe(400);
  expect(state.mockState().paymentSources).toEqual(sources);
});
