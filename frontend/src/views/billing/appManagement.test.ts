import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { sf } from "@/platform/mock/util";
import { fetchSubscriptions } from "@/stores/actions/billing";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { emit } from "@/stores/dispatcher";
import { directoryProducts } from "../discoverApps/storeData";
import { appSelection, prepareAppCheckout } from "../discoverApps/subscription";
import { appChangeApplied, applyAppChange, managedApp, reviewAppChange, switchOptions, type AppChange } from "./appManagement";
import { SubscriptionPurchase } from "./subscriptionSettlement";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, proxied: (url: string) => url }));
const id = (n: number) => sf(Date.UTC(2025, 6, 12), n);
const root = "/users/@me/billing/subscriptions";
const writes = () => service.request.mock.calls.filter(([method, path]) => method !== "GET" && path.startsWith(root) && !path.endsWith("/preview"));
const subscriptions = () => state.mockState().gameCommerce.appSubscriptions;
const latest = async () => managedApp(session, (await fetchSubscriptions(session)).apps[0]);
let session: PrivatePanelSession, mounted: boolean;
const submit = (review: Awaited<ReturnType<typeof reviewAppChange>>, signal = new AbortController().signal) => applyAppChange(session, review, vi.fn(), signal);

async function buy(server = false) {
  const { plans } = await directoryProducts(id(1000), ME.id);
  const tier = plans.find((tier) => tier.sku.id === id(server ? 41 : 33));
  if (!tier) throw new Error("Missing app fixture");
  const checkout = await prepareAppCheckout(appSelection(tier, ME.id), server ? G.lounge.id : null);
  await new SubscriptionPurchase(checkout).submit(true);
  service.request.mockClear();
  return latest();
}

beforeEach(() => {
  const snapshot = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(snapshot);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(snapshot));
  mounted = true;
  session = privatePanelSession(() => mounted);
});
afterEach(() => { emit("LOGOUT", {}); vi.restoreAllMocks(); });

test("the summary counts only owned, active app plans and never exposes private payment details", async () => {
  const row = await buy();
  const [sub] = subscriptions();
  subscriptions().push({ ...sub, id: "10", status: 0 }, { ...sub, id: "11", status: 4 }, { ...sub, id: "12", user_id: id(66) },
    { ...sub, id: "13", gift_subscription: { id: "55" } });
  const { apps, nitro, rows } = await fetchSubscriptions(session);
  expect(nitro).toHaveLength(1);
  expect(rows).toEqual([]);
  expect(apps).toEqual([row.target]);
  expect(JSON.stringify(apps)).not.toContain(sub.payment_source_id);
  expect(row).toMatchObject({ name: "Pixel Foundry Plus", app: { id: id(1000) }, price: 199, alternatives: true, target: { guildId: null } });
  expect(service.request.mock.calls.some(([, path]) => path === `/subscription-plans/${id(32)}/subscription-group-listing`)).toBe(true);
  expect(writes()).toHaveLength(0);
});

test("cancel preserves access through the paid period and resume explicitly expects zero today", async () => {
  const row = await buy();
  const cancel = await reviewAppChange(session, row, { kind: "cancel" });
  expect(writes()).toEqual([]);
  expect(await submit(cancel)).toBe(true);
  expect(writes()[0].slice(0, 2)).toEqual(["DELETE", `${root}/${row.target.id}`]);
  expect(state.mockState().gameCommerce.appEntitlements.map((grant) => grant.sku_id)).toEqual([id(33)]);
  const canceled = await latest();
  expect(canceled.target).toMatchObject({ status: 3, end: row.target.end });
  const resume = await reviewAppChange(session, canceled, { kind: "resume" });
  expect(resume.price).toMatchObject({ amount: 199, total: 219, currency: "usd" });
  expect(await submit(resume)).toBe(true);
  expect(writes()[1][3]).toMatchObject({ status: 1, expected_invoice_price: { amount: 0, currency: "usd" }, expected_renewal_price: { amount: 199, currency: "usd" } });
  expect(writes()[1][3]).not.toHaveProperty("items");
  expect((await latest()).target.status).toBe(1);
  await expect(submit(resume)).rejects.toThrow();
  expect(writes()).toHaveLength(2);
});

test("leaving a server retains cancellation but blocks renewal and switch", async () => {
  const row = await buy(true);
  emit("GUILD_DELETE", { id: G.lounge.id });
  await expect(switchOptions(session, row)).rejects.toThrow();
  expect(await submit(await reviewAppChange(session, row, { kind: "cancel" }))).toBe(true);
  await expect(reviewAppChange(session, await latest(), { kind: "resume" })).rejects.toThrow();
  expect(writes().map(([method]) => method)).toEqual(["DELETE"]);
});

test("a plan switch is a PATCH against the reviewed record, never a new subscription if it disappears", async () => {
  const row = await buy();
  const tiers = await switchOptions(session, row);
  expect(tiers.map((tier) => tier.sku.id)).toEqual([id(33), id(44)]);
  const selection = appSelection(tiers[1], session.account, { ...row.target, assertCurrent: session.assertCurrent });
  const purchase = new SubscriptionPurchase(await prepareAppCheckout(selection, null));
  const prior = subscriptions().pop();
  state.mockState().gameCommerce.appEntitlements = [];
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(writes()).toEqual([]);
  if (!prior) throw new Error("Missing subscription");
  subscriptions().push(prior);
  await purchase.submit(true);
  expect(writes()[0].slice(0, 2)).toEqual(["PATCH", `${root}/${row.target.id}`]);
  expect((await latest()).tierId).toBe(id(44));
});

test("changing saved payment source or currency quotes the exact renewal and retains the plan", async () => {
  const source = { id: id(104), type: 1, payment_gateway: 1, last_4: "1234", brand: "Visa" };
  state.mockState().paymentSources.push(source);
  const row = await buy();
  const method = await reviewAppChange(session, row, { kind: "source", sourceId: source.id });
  expect(writes()).toHaveLength(0);
  expect(await submit(method)).toBe(true);
  expect(writes()[0][3]).toMatchObject({ payment_source_id: source.id, expected_renewal_price: { currency: "usd", amount: 199 } });
  const currency = await reviewAppChange(session, await latest(), { kind: "currency", currency: "eur" });
  expect(currency.price).toEqual({ currency: "eur", amount: 249, total: 274 });
  expect(await submit(currency)).toBe(true);
  expect(writes()[1][3]).toMatchObject({ currency: "eur", expected_invoice_price: { amount: 0, currency: "eur" }, expected_renewal_price: { amount: 249, currency: "eur" } });
  expect(subscriptions()[0]).toMatchObject({ currency: "eur", payment_source_id: source.id, items: [{ plan_id: id(32), quantity: 1 }] });
  const updated = await latest();
  const tiers = await switchOptions(session, updated);
  const review = await prepareAppCheckout(appSelection(tiers[1], ME.id, { ...updated.target, assertCurrent: session.assertCurrent }), null);
  expect(review.renewal).toMatchObject({ currency: "eur", subtotal: 549 });
  await new SubscriptionPurchase(review).submit(true);
  expect((await latest()).target).toMatchObject({ currency: "eur", planId: id(43) });
  const [pro, plus] = await switchOptions(session, await latest());
  expect(pro.sku.id).toBe(id(44));
  const downgrade = await prepareAppCheckout(appSelection(plus, ME.id), null);
  await new SubscriptionPurchase(downgrade).submit(true);
  const scheduled = await latest();
  expect(scheduled.plan).toMatchObject({ currency: "eur", price: 549, sku_id: id(44) });
  expect(scheduled.renewal).toMatchObject({ currency: "eur", price: 249, sku_id: id(33) });
  expect(service.request.mock.calls).toContainEqual(["GET", `/store/published-listings/skus/${id(44)}/subscription-plans`, { include_unpublished: ["true"] }, undefined]);
});

test.each(["account", "period", "server", "tier", "renewal", "credential", "connection", "close", "dismiss", "gateway", "price"])(
  "a changed %s revokes confirmation before a management write", async (reason) => {
    const row = await buy(true);
    const action: AppChange = reason === "price" ? { kind: "currency", currency: "eur" } : { kind: "cancel" };
    const review = await reviewAppChange(session, row, action);
    const controller = new AbortController();
    const [sub] = subscriptions();
    if (reason === "account") sub.user_id = id(200);
    if (reason === "period") sub.current_period_end = "2099-01-01T10:00:00Z";
    if (reason === "server") sub.metadata = { application_subscription_guild_id: G.pixel.id };
    if (reason === "tier") sub.items[0].plan_id = id(43);
    if (reason === "renewal") sub.renewal_mutations = { items: [{ plan_id: id(44), quantity: 1 }] };
    if (reason === "credential") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: buildSnapshot(state.mockState()).auth_session_id_hash });
    if (reason === "connection") emit("CONNECTION_CLOSED", {});
    if (reason === "close") mounted = false;
    if (reason === "dismiss") controller.abort();
    if (reason === "gateway") sub.payment_gateway = 3;
    if (reason === "price") service.request.mockImplementation((...args: Parameters<typeof request>) =>
      args[1].endsWith("/preview") ? { status: 200, body: { subtotal: 3200, total: 3250, currency: "eur" } } : request(...args));
    await expect(submit(review, controller.signal)).rejects.toThrow();
    expect(writes()).toEqual([]);
  });

test.each([3, 4, 6, 9])("externally billed subscription %s cannot be edited or switched in the desktop checkout", async (gateway) => {
  await buy();
  subscriptions()[0].payment_gateway = gateway;
  const row = await latest();
  expect(row.target.external).toBe(true);
  await expect(reviewAppChange(session, row, { kind: "cancel" })).rejects.toThrow();
  await expect(switchOptions(session, row)).rejects.toThrow();
  const other = (await directoryProducts(id(1000), ME.id)).plans.find((tier) => tier.sku.id === id(44));
  if (!other) throw new Error("Missing alternative");
  await expect(prepareAppCheckout(appSelection(other, ME.id), null)).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test("a missing response after cancellation can be checked without resending the DELETE", async () => {
  const review = await reviewAppChange(session, await buy(), { kind: "cancel" });
  service.request.mockImplementation((...args: Parameters<typeof request>) => {
    const result = request(...args);
    if (args[0] === "DELETE") throw new Error("offline");
    return result;
  });
  await expect(submit(review)).rejects.toThrow();
  expect(await appChangeApplied(session, review)).toBe(true);
  expect(writes()).toHaveLength(1);
});
