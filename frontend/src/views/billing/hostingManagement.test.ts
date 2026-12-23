import { afterEach, assert, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { hostingTarget } from "@/stores/actions/billing";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { emit } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import type { InvoicePreview } from "./data";
import { applyHostingChange, hostingChangeApplied, hostingPaymentOptions, reviewHostingChange, type HostingChangeReview } from "./hostingManagement";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const root = "/users/@me/billing/subscriptions";
const writes = () => service.request.mock.calls.filter(([method, path]) => method !== "GET" && path.startsWith(root) && !path.endsWith("/preview"));
const payments = murmurhash3("2026-10-gsh-change-payment-method");

afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(mode = "payments") {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-08T15:00:00Z"));
  vi.stubGlobal("location", { search: `?mock&hosting=${mode}` });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(state));
  const session = privatePanelSession(() => true);
  const { servers, subscriptions } = state.hosting;
  const sub = subscriptions[0], target = hostingTarget(sub, session.account);
  assert(target);
  const member = { target, server: { ...servers[0] } };
  const controller = new AbortController();
  const submit = (review: HostingChangeReview, submitting = () => {}) => applyHostingChange(session, review, submitting, controller.signal);
  return { state, member, session, controller, submit, sub, server: servers[0] };
}

test("cancel can drop a pending downgrade without a catalog, payment method, Shop access or purchase preview", async () => {
  const { session, member, state, sub, submit } = open("scheduled");
  useExperimentStore.getState().user.clear();
  state.paymentSources = [];
  const review = await reviewHostingChange(session, member, { kind: "cancel" });
  expect(writes()).toEqual([]);
  expect(await submit(review)).toBe(true);
  expect(writes()).toEqual([["DELETE", `${root}/${sub.id}`, null, undefined]]);
  expect(service.request.mock.calls.some(([, path]) => /subscription-plans|payment-sources|preview/.test(path))).toBe(false);
  expect(sub).toMatchObject({ status: 3, canceled_at: expect.any(String), renewal_mutations: null });
  expect(Date.parse(sub.current_period_end)).toBe(member.target.end);
});

test("resume restores the specific billed item with zero due today, even without the payments experiment", async () => {
  const { session, member, sub, submit } = open("cancelled");
  useExperimentStore.getState().user.delete(payments);
  const review = await reviewHostingChange(session, member, { kind: "resume" });
  expect(review.price).toEqual({ amount: 799, total: 799, currency: "usd" });
  expect(service.request.mock.calls).toContainEqual(["GET", `/store/published-listings/skus/${member.server.sku_id}/subscription-plans`, { include_unpublished: ["false"] }, undefined]);
  expect(service.request.mock.calls).toContainEqual(["PATCH", `${root}/${sub.id}/preview`, null, { renewal: true, apply_entitlements: false }]);
  expect(await submit(review)).toBe(true);
  expect(writes()[0][3]).toEqual({ status: 1, items: [{ id: member.target.itemId, plan_id: member.target.planId, quantity: 1 }], currency: "usd",
    gateway_checkout_context: null, purchase_token: expect.any(String), payment_source_token: null, expected_invoice_price: { amount: 0, currency: "usd" },
    expected_renewal_price: { amount: 799, currency: "usd" } });
  expect(sub).toMatchObject({ status: 1, canceled_at: null });
  await expect(submit(review)).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});

test("method and currency use the scheduled renewal and never replace the active Pioneer item", async () => {
  const { session, state, member, sub, submit } = open("scheduled");
  const next = state.paymentSources.find((row) => row.type === 1 && row.id !== sub.payment_source_id && !row.invalid);
  assert(next);
  next.billing_address = { line_1: "Private address" };
  const options = await hostingPaymentOptions(session, member);
  expect(options.methods.some((method) => method.id === next.id)).toBe(true);
  expect(JSON.stringify(options)).not.toContain("Private address");
  const method = await reviewHostingChange(session, member, { kind: "source", sourceId: next.id });
  expect(method.price?.amount).toBe(799);
  expect(await submit(method)).toBe(true);
  await hostingPaymentOptions(session, member);
  const currency = await reviewHostingChange(session, member, { kind: "currency", currency: "eur" });
  expect(currency.price?.currency).toBe("eur");
  expect(await submit(currency)).toBe(true);
  const [first, second] = writes().map((call) => call[3]);
  expect(first).toMatchObject({ payment_source_id: next.id, expected_renewal_price: { amount: 799, currency: "usd" } });
  expect(first).not.toHaveProperty("currency");
  expect(second).toMatchObject({ currency: "eur", expected_invoice_price: { amount: 0, currency: "eur" },
    expected_renewal_price: { amount: currency.price?.amount, currency: "eur" } });
  expect(second).not.toHaveProperty("payment_source_id");
  for (const body of [first, second]) for (const key of ["items", "status", "load_id"]) expect(body).not.toHaveProperty(key);
  expect(sub).toMatchObject({ payment_source_id: next.id, currency: "eur", items: [{ id: member.target.itemId, plan_id: member.target.planId }],
    renewal_mutations: { items: [{ plan_id: member.target.renewalId }] } });
});

test("a newly enrolled source needs a refreshed picker, and a rotated identity revokes both picker and review", async () => {
  const { session, state, member, submit } = open();
  await hostingPaymentOptions(session, member);
  const card = { id: "982", type: 1, payment_gateway: 1, brand: "Visa", last_4: "1234" };
  const change = { kind: "source", sourceId: card.id } as const;
  state.paymentSources.push(card);
  await expect(reviewHostingChange(session, member, change)).rejects.toThrow();
  await hostingPaymentOptions(session, member);
  const review = await reviewHostingChange(session, member, change);
  card.last_4 = "4321";
  await expect(reviewHostingChange(session, member, change)).rejects.toThrow();
  await expect(submit(review)).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test.each(["owner", "external", "expired", "start", "item", "server", "duplicate", "pending", "source", "account", "dismiss"])(
  "a change of %s invalidates the review before any write", async (reason) => {
    const { session, member, state, server, sub, controller, submit } = open("cancelled");
    const review = await reviewHostingChange(session, member, { kind: "resume" });
    if (reason === "owner") sub.user_id = "22";
    if (reason === "external") sub.payment_gateway = 9;
    if (reason === "expired") vi.setSystemTime(member.target.end);
    if (reason === "start") sub.current_period_start = new Date(member.target.start + 1).toISOString();
    if (reason === "item") sub.items[0].id = "61";
    if (reason === "server") server.game_id = "62";
    if (reason === "duplicate") state.hosting.subscriptions.push({ ...sub });
    if (reason === "pending") sub.renewal_mutations = { items: [] };
    if (reason === "source") state.paymentSources.push({ ...state.paymentSources[0], id: sub.payment_source_id });
    if (reason === "account") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    if (reason === "dismiss") controller.abort();
    await expect(submit(review)).rejects.toThrow();
    expect(writes()).toEqual([]);
  });

test.each(["premature", "other plan", "duplicate line", "currency", "tax", "disabled", "changed total", "wrong SKU"])(
  "a %s renewal cannot authorize a restore", async (reason) => {
    const { session, member, submit } = open("cancelled");
    const review = await reviewHostingChange(session, member, { kind: "resume" });
    service.request.mockImplementation((...args: Parameters<typeof request>) => {
      const response = request(...args);
      if (reason === "wrong SKU" && args[1].endsWith("/subscription-plans")) return { ...response, body: [{ ...(response.body as object[])[0], sku_id: "8" }] };
      if (!args[1].endsWith("/preview")) return response;
      const invoice = structuredClone(response.body) as InvoicePreview;
      const item = invoice.invoice_items?.[0];
      assert(item);
      if (reason === "premature") invoice.subscription_period_start = new Date().toISOString();
      if (reason === "other plan") item.subscription_plan_id = "91";
      if (reason === "duplicate line") invoice.invoice_items = [item, item];
      if (reason === "currency") invoice.currency = "eur";
      if (reason === "tax") invoice.tax = -1;
      if (reason === "disabled") invoice.checkout_context = { payment_sources: [] };
      if (reason === "changed total") { invoice.tax = 30; invoice.total += 30; }
      return { ...response, body: invoice };
    });
    await expect(submit(review)).rejects.toThrow();
    expect(writes()).toEqual([]);
  });

test("the payments assignment is checked again after provider preparation, at dispatch", async () => {
  const { session, member, submit } = open();
  await hostingPaymentOptions(session, member);
  const change = { kind: "currency", currency: "eur" } as const;
  const review = await reviewHostingChange(session, member, change);
  await expect(submit(review, () => { useExperimentStore.getState().user.delete(payments); })).rejects.toThrow();
  await expect(hostingPaymentOptions(session, member)).rejects.toThrow();
  await expect(reviewHostingChange(session, member, change)).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test("a definitive decline releases the review, while an ambiguous response permits only verification", async () => {
  const { session, member, controller, sub } = open("cancelled");
  const review = await reviewHostingChange(session, member, { kind: "resume" });
  const pending: boolean[] = [];
  const send = () => applyHostingChange(session, review, (value) => pending.push(value), controller.signal);
  service.request.mockImplementation((...args: Parameters<typeof request>) => {
    if (args[0] === "PATCH" && args[1] === `${root}/${sub.id}`) return { status: writes().length === 1 ? 400 : 408, body: { code: 100010 } };
    return request(...args);
  });
  await expect(send()).rejects.toMatchObject({ status: 400 });
  expect(pending).toEqual([true, false]);
  await expect(send()).rejects.toMatchObject({ status: 408 });
  expect(pending).toEqual([true, false, true]);
  await expect(send()).rejects.toThrow();
  expect(await hostingChangeApplied(session, review)).toBe(false);
  expect(writes()).toHaveLength(2);
});

test("lost acknowledgments permit exact receipt checks but never concurrent or repeated mutations", async () => {
  const { session, member, submit, state, sub, server } = open();
  await hostingPaymentOptions(session, member);
  const review = await reviewHostingChange(session, member, { kind: "currency", currency: "eur" });
  const previous = sub.payment_source_id;
  service.request.mockImplementation((...args: Parameters<typeof request>) => {
    const result = request(...args);
    if (args[0] === "PATCH" && args[1] === `${root}/${sub.id}`) throw new Error("lost response");
    return result;
  });
  const pending = submit(review);
  await expect(submit(review)).rejects.toThrow();
  await expect(pending).rejects.toThrow();
  await expect(submit(review)).rejects.toThrow();
  const verify = () => hostingChangeApplied(session, review);
  expect(await verify()).toBe(true);
  state.hosting.subscriptions.push({ ...sub });
  expect(await verify()).toBe(false);
  state.hosting.subscriptions.pop();
  sub.payment_source_id = "99";
  expect(await verify()).toBe(false);
  sub.payment_source_id = previous;
  sub.items[0].id = "98";
  expect(await verify()).toBe(false);
  sub.items[0].id = member.target.itemId;
  server.id = "97";
  expect(await verify()).toBe(false);
  server.id = member.server.id;
  expect(await verify()).toBe(true);
  emit("CONNECTION_CLOSED", {});
  await expect(verify()).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});
