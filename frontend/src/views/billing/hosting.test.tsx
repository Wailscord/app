import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { HOSTING, personalServers } from "@/platform/mock/fixtures/hosting";
import { hostingSubscriptions } from "@/platform/mock/rest/hostingBilling";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { billingSessionId } from "./data";
import { hostingReceipt, prepareHostingCheckout, type HostingOrder } from "./hosting";
import { SubscriptionLegal } from "./SubscriptionLegal";
import { pendingSubscription, SubscriptionPurchase } from "./subscriptionSettlement";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const root = "/users/@me/billing/subscriptions";
const writes = () => service.request.mock.calls.filter(([method, path]) => method !== "GET" && path.startsWith(root) && !path.endsWith("/preview"));

afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function open(mode = "on", standard = false) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-08T15:00:00Z"));
  vi.stubGlobal("location", { search: `?mock&hosting=${mode}${standard ? "&gifts=trial-new" : ""}` });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(state));
  const { servers, subscriptions } = state.hosting;
  const big = mode === "owned";
  const order: HostingOrder = {
    account: ME.id, session: billingSessionId(), gameId: HOSTING.gameId, gameName: "Pixel Foundry", skuId: big ? HOSTING.big : HOSTING.small,
    planGroup: [HOSTING.small, HOSTING.big], planName: big ? "Pioneer" : "Scout", amount: big ? 1599 : standard ? 999 : 799, currency: "usd",
    serverName: servers.length ? "" : "Moon Lake", regionId: servers.length ? "" : HOSTING.region,
    active: servers.length ? { subscriptionId: subscriptions[0].id, serverId: servers[0].id, skuId: servers[0].sku_id, upgrade: big } : undefined,
    current: () => true, canSubmit: () => true, revalidate: vi.fn(async () => {}),
  };
  return { order, state, servers, subscriptions };
}

test.each([true, false])("create sends reviewed metadata only on the confirmed charge (standard: %s)", async (standard) => {
  const { order, servers } = open("on", standard);
  const quote = await prepareHostingCheckout(order);
  const purchase = new SubscriptionPurchase(quote);
  await expect(purchase.submit(false)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
  const first = purchase.submit(true);
  await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
  await Promise.all([first, purchase.submit(true)]);
  expect(order.revalidate).toHaveBeenCalledOnce();
  expect(purchase.state).toBe("complete");
  expect(writes()).toHaveLength(1);
  expect(writes()[0][3]).toMatchObject({ metadata: { game_server_name: "Moon Lake", game_server_region: HOSTING.region },
    items: [{ plan_id: quote.plan.id, quantity: 1 }], expected_invoice_price: { amount: order.amount, currency: "usd" },
    expected_renewal_price: { amount: order.amount, currency: "usd" }, payment_source_id: quote.paymentSourceId });
  expect(service.request.mock.calls.filter(([, path]) => path.endsWith("/preview")).every(([, , , body]) => !body.metadata)).toBe(true);
  expect(servers[0]).toMatchObject({ name: "Moon Lake", sku_id: HOSTING.small, subscription_id: purchase.subscription?.id });
  await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});

test.each(["owned", "upgrade"])("a change from %s keeps the billing item and schedules only downgrades", async (mode) => {
  const { order, servers, subscriptions } = open(mode);
  const before = structuredClone(subscriptions[0]);
  const quote = await prepareHostingCheckout(order);
  const downgrade = mode === "upgrade";
  const previews = service.request.mock.calls.filter(([, path]) => path.endsWith("/preview"));
  expect(previews.map(([, , , body]) => [body.renewal, body.apply_entitlements])).toEqual([[downgrade, true], [true, false]]);
  const legal = renderToStaticMarkup(<SubscriptionLegal checkout={quote} />);
  expect(legal).toContain(downgrade ? "Downgrade" : "Upgrade");
  expect(legal).toContain(downgrade ? "$0.00 today, then $7.99" : "$15.99 plus applicable taxes");
  const purchase = new SubscriptionPurchase(quote);
  await purchase.submit(true);
  expect(purchase.state).toBe("complete");
  expect(writes()).toHaveLength(1);
  expect(writes()[0].slice(0, 2)).toEqual(["PATCH", `${root}/${before.id}`]);
  const body = writes()[0][3];
  expect(body).not.toHaveProperty("metadata");
  expect(body.items).toEqual([{ id: before.items[0].id, plan_id: quote.plan.id, quantity: 1 }]);
  expect(body.expected_invoice_price.amount).toBe(quote.invoice.total);
  expect(servers[0]).toMatchObject({ name: "Midnight Isles", sku_id: HOSTING.big, max_players_count: 24 });
  if (downgrade) {
    expect(subscriptions[0].items).toEqual(before.items);
    expect(subscriptions[0].renewal_mutations?.items).toEqual(body.items);
    expect(hostingReceipt(quote, { ...subscriptions[0], items: body.items, renewal_mutations: null })).toBe(false);
    await expect(prepareHostingCheckout(order)).rejects.toThrow();
  } else {
    expect(quote.invoice.total).toBeLessThan(order.amount);
    expect(subscriptions[0].items).toEqual(body.items);
    expect(hostingReceipt(quote, { ...before, renewal_mutations: { items: body.items } })).toBe(false);
  }
});

test.each(["source", "source absent", "catalog", "owner changed", "eligibility changed", "stale session", "wrong SKU", "wrong cadence", "disabled source"])(
  "no commitment on %s after review", async (reason) => {
    const { order, state } = open();
    const quote = await prepareHostingCheckout(order);
    const source = state.paymentSources.find((row) => row.id === quote.paymentSourceId);
    assert(source);
    if (reason === "source") source.last_4 = "0001";
    if (reason === "source absent") state.paymentSources = [];
    if (reason === "catalog") order.revalidate = async () => { throw new Error("catalog changed"); };
    if (reason === "owner changed") order.canSubmit = () => false;
    if (reason === "eligibility changed") order.revalidate = async () => { order.current = () => false; };
    if (reason === "stale session") order.revalidate = async () => { emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" }); };
    service.request.mockImplementation((...args: Parameters<typeof request>) => {
      const response = request(...args);
      if (args[1].endsWith("/subscription-plans") && Array.isArray(response.body)) {
        if (reason === "wrong SKU") response.body[0].sku_id = HOSTING.big;
        if (reason === "wrong cadence") response.body[0].interval = 2;
      }
      if (reason === "disabled source" && args[1].endsWith("/preview") && typeof args[3] === "object" && args[3] && "renewal" in args[3] && args[3].renewal) {
        return { status: 200, body: { ...quote.renewal, checkout_context: { payment_sources: [{ id: source.id, enabled: false }] } } };
      }
      return response;
    });
    await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
    expect(writes()).toHaveLength(0);
    expect(pendingSubscription(quote)).toBeUndefined();
  });

test("a wallet cannot fund hosting and a later saved card requires a new review", async () => {
  const { order, state } = open();
  const sources = state.paymentSources;
  state.paymentSources = [{ id: "77", type: 19, payment_gateway: 10, default: true }];
  const quote = await prepareHostingCheckout(order);
  expect(quote.paymentSourceId).toBeNull();
  state.paymentSources = sources;
  await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
});

test("a replacement login cannot consume a delayed commitment or poll the previous owner's inventory", async () => {
  const { order } = open();
  const quote = await prepareHostingCheckout(order);
  const purchase = new SubscriptionPurchase(quote);
  service.request.mockImplementation((...args: Parameters<typeof request>) => {
    const reply = request(...args);
    if (args[0] === "POST" && args[1] === root) emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    return reply;
  });
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(purchase.subscription).toBeUndefined();
  expect(pendingSubscription(quote)).toBeUndefined();
  await expect(Promise.resolve().then(() => purchase.verify())).rejects.toThrow();
  expect(service.request.mock.calls.some(([, path]) => path === "/users/@me/game-servers")).toBe(false);
  expect(writes()).toHaveLength(1);
});

test.each(["owner", "type", "status", "multiple items", "external", "expired", "different plan", "scheduled"])(
  "active subscription cannot be replaced after a change to %s", async (reason) => {
    const { order, subscriptions } = open("owned");
    const quote = await prepareHostingCheckout(order);
    const row = subscriptions[0];
    if (reason === "owner") row.user_id = "2";
    if (reason === "type") Object.assign(row, { type: 3 });
    if (reason === "status") row.status = 3;
    if (reason === "multiple items") row.items.push({ plan_id: "8", quantity: 1 });
    if (reason === "external") row.payment_gateway = 9;
    if (reason === "expired") row.current_period_end = new Date(Date.now() - 1).toISOString();
    if (reason === "different plan") row.items[0].plan_id = quote.plan.id;
    if (reason === "scheduled") row.renewal_mutations = { items: row.items };
    await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
    expect(writes()).toHaveLength(0);
  });

test.each(["timeout", "conflict", "pending", "wrong owner", "wrong source", "wrong plan", "old receipt"])(
  "an ambiguous %s is reconciled against the new owned instance, never charged twice", async (reason) => {
    const { order, servers, subscriptions } = open();
    if (reason === "old receipt") {
      servers.push(...personalServers("owned"));
      subscriptions.push(...hostingSubscriptions(servers));
    }
    const quote = await prepareHostingCheckout(order);
    const purchase = new SubscriptionPurchase(quote);
    service.request.mockImplementation((...args: Parameters<typeof request>) => {
      const response = request(...args);
      if (args[0] !== "POST" || args[1] !== root) return response;
      if (reason === "timeout") throw new Error("response lost");
      if (reason === "conflict") return { status: 409, body: {} };
      const receipt = structuredClone(subscriptions.at(-1));
      assert(receipt);
      if (reason === "wrong owner") receipt.user_id = "2";
      if (reason === "wrong source") receipt.payment_source_id = "3";
      if (reason === "wrong plan") receipt.items[0].plan_id = "4";
      if (reason === "old receipt") receipt.id = subscriptions[0].id;
      return { status: reason === "pending" ? 202 : 200, body: receipt };
    });
    if (reason === "timeout" || reason === "conflict") await expect(purchase.submit(true)).rejects.toThrow();
    else await purchase.submit(true);
    expect(purchase.state).toBe("pending");
    expect(pendingSubscription(quote)).toBe(purchase);
    await expect(new SubscriptionPurchase(quote).submit(true)).rejects.toThrow();
    const created = servers.at(-1);
    assert(created);
    created.region_id = "other";
    await expect(purchase.verify()).rejects.toThrow();
    created.region_id = HOSTING.region;
    await purchase.verify();
    expect(purchase.subscription?.id).toBe(created.subscription_id);
    expect(writes()).toHaveLength(1);
  });
