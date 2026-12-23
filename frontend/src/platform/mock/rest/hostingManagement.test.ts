import { afterEach, assert, expect, test, vi } from "vitest";
import { HOSTING } from "../fixtures/hosting";
import { request } from "../index";
import * as mock from "../state";
import { iso } from "../util";
import type { HostingSubscription } from "./hostingBilling";

const root = "/users/@me/billing/subscriptions";
const renewal = { renewal: true, apply_entitlements: false };
function session(mode: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T12:00:00Z"));
  vi.stubGlobal("location", new URL(`https://localhost/?mock&stage=connected&hosting=${mode}`));
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  return state;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function inventory() {
  const result = request("GET", root, null, null);
  expect(result.status).toBe(200);
  return (result.body as HostingSubscription[]).filter((row) => row.type === 4);
}
function confirmation(amount: number, currency = "usd") {
  return { gateway_checkout_context: null, purchase_token: "offline", payment_source_token: null, expected_invoice_price: { amount: 0, currency },
    expected_renewal_price: { amount, currency } };
}

test("cancel targets the specified server among identical plans, even without Shop access", () => {
  const state = session("statuses");
  state.hosting.mode = null;
  const before = inventory(), target = before[1], path = `${root}/${target.id}`;
  const servers = structuredClone(state.hosting.servers);
  expect(request("DELETE", path, null, { status: 3 }).status).toBe(400);
  expect(request("DELETE", path, null, null).status).toBe(204);
  expect(request("DELETE", path, null, null).status).toBe(400);
  expect(inventory()).toEqual(before.map((row) => row === target ? { ...row, status: 3, canceled_at: iso(Date.now()), renewal_mutations: null } : row));
  expect(state.hosting.servers).toEqual(servers);
});

test("non-active personal memberships remain cancelable until expiry, but external billing does not", () => {
  const { subscriptions } = session("statuses").hosting;
  for (const [index, status] of [2, 6, 7, 8, 9].entries()) {
    const sub = subscriptions[index];
    sub.status = status;
    const path = `${root}/${sub.id}`;
    sub.payment_gateway = 9;
    expect(request("DELETE", path, null, null).status).toBe(400);
    sub.payment_gateway = 1;
    const end = sub.current_period_end;
    sub.current_period_end = iso(Date.now());
    expect(request("DELETE", path, null, null).status).toBe(400);
    sub.current_period_end = end;
    expect(request("DELETE", path, null, null).status).toBe(204);
    expect(sub).toMatchObject({ status: 3, canceled_at: iso(Date.now()), current_period_end: end });
  }
});

test("restore requires the canceled item, current currency and exact zero-due renewal, exactly once", () => {
  session("cancelled");
  const [before] = inventory(), path = `${root}/${before.id}`, [item] = before.items;
  expect(request("PATCH", `${path}/preview`, null, renewal).body).toMatchObject({ subtotal: 799, currency: "usd",
    subscription_period_start: before.current_period_end, subscription_period_end: iso(Date.UTC(2027, 1, 28, 12)),
    invoice_items: [{ subscription_plan_id: item.plan_id, quantity: 1 }] });
  const resume = { status: 1, currency: "usd", items: [item], ...confirmation(799) };
  for (const change of [
    { items: [] }, { items: [item, item] }, { items: [{ ...item, id: before.id }] }, { items: [{ ...item, quantity: 2 }] },
    { items: [{ ...item, plan_id: HOSTING.big }] }, { currency: "eur", ...confirmation(719, "eur") }, { payment_source_id: before.payment_source_id },
    { expected_invoice_price: { amount: 1, currency: "usd" } }, confirmation(999), { purchase_token: "" }, { load_id: "checkout" },
    { payment_source_token: "unrelated" },
  ]) expect(request("PATCH", path, null, { ...resume, ...change }).status).toBe(400);
  expect(inventory()).toEqual([before]);
  expect(request("PATCH", path, null, resume).status).toBe(200);
  expect(request("PATCH", path, null, resume).status).toBe(400);
  expect(inventory()).toEqual([{ ...before, status: 1, canceled_at: null }]);
});

test("source and currency changes price the scheduled Scout renewal, not the running Pioneer", () => {
  const state = session("scheduled");
  const [before] = inventory(), path = `${root}/${before.id}`;
  const card = state.paymentSources.find((row) => row.id !== before.payment_source_id && row.type === 1);
  assert(card && before.renewal_mutations);
  const next = before.renewal_mutations.items[0].plan_id;
  const currency = { currency: "eur" };
  expect(request("PATCH", `${path}/preview`, null, { ...renewal, ...currency }).body).toMatchObject({ subtotal: 719, currency: "eur",
    invoice_items: [{ subscription_plan_id: next, quantity: 1, amount: 719 }], checkout_context: { allowed_currencies: ["usd", "eur"] } });
  expect(request("PATCH", path, null, { ...currency, ...confirmation(1439, "eur") }).status).toBe(400);
  expect(request("PATCH", path, null, { ...currency, ...confirmation(719, "eur") }).status).toBe(200);
  const method = { payment_source_id: card.id };
  expect(request("PATCH", `${path}/preview`, null, { ...renewal, ...method }).body).toMatchObject({ currency: "eur", subtotal: 719 });
  expect(request("PATCH", path, null, { ...method, ...confirmation(719, "eur") }).status).toBe(200);
  expect(inventory()).toEqual([{ ...before, ...currency, ...method }]);
  expect(state.hosting.servers[0].sku_id).toBe(HOSTING.big);
  expect(request("DELETE", path, null, null).status).toBe(204);
  expect(request("PATCH", `${path}/preview`, null, renewal).body).toMatchObject({ subtotal: 1439, currency: "eur",
    invoice_items: [{ subscription_plan_id: before.items[0].plan_id }] });
  expect(request("PATCH", path, null, { ...currency, ...confirmation(1439, "eur"), status: 1, items: before.items }).status).toBe(200);
  expect(inventory()).toEqual([{ ...before, ...currency, ...method, renewal_mutations: null }]);
});

test("reject mixed, unfunded and stale updates rather than changing the saved payment", () => {
  const state = session("payments");
  const [before] = inventory(), path = `${root}/${before.id}`;
  const card = state.paymentSources.find((row) => row.type === 1 && row.id !== before.payment_source_id);
  const wallet = state.paymentSources.find((row) => row.type === 19);
  assert(card && wallet);
  const method = { payment_source_id: card.id };
  for (const change of [{ ...method, currency: "eur" }, { payment_source_id: wallet.id }, { currency: "xyz" }, { items: before.items },
    { ...method, load_id: "checkout" }, { payment_source_id: before.payment_source_id }]) {
    expect(request("PATCH", `${path}/preview`, null, { ...renewal, ...change }).status).toBe(400);
    expect(request("PATCH", path, null, { ...confirmation(799), ...change }).status).toBe(400);
  }
  expect(request("PATCH", `${path}/preview`, null, { ...renewal, ...method }).status).toBe(200);
  card.invalid = true;
  expect(request("PATCH", path, null, { ...confirmation(799), ...method }).status).toBe(400);
  expect(inventory()).toEqual([before]);
});
