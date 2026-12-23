import { afterEach, assert, expect, test, vi } from "vitest";
import { useContributions } from "@/extensions/registry";
import { request as route } from "@/platform/mock";
import { DMS } from "@/platform/mock/fixtures/dms";
import { ME, U } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { navigate } from "@/router";
import { emit } from "@/stores/dispatcher";
import { select } from "@/stores/selected";
import { basicSKU, nitroSKU } from "@/views/nitroOrbs/checkout";
import { closeSettings, openSettings } from "@/views/settings/store";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { giftPlans, GiftPriceChanged, GiftPurchase, pendingGift, quoteGift } from "./giftSale";
import { openGiftSelection } from "./openGiftSelection";
import { giftPanel, giftRecipient, storeGiftPanel } from "./target";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: { setLocation: vi.fn(async () => undefined) },
  NativeEvents: {}, isMock: true, proxied: (s: string) => s }));
const accepted = { immediate: true, statutory: false };
const charge = ([method, path]: unknown[]) => method === "POST" && String(path).endsWith("/purchase");
const charges = () => service.request.mock.calls.filter(charge);
const paymentId = "1400000000000000025";
const giftCode = "PrivateGift000001";

afterEach(() => {
  emit("LOGOUT", null);
  closeSettings();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function open() {
  vi.stubGlobal("location", new URL("http://localhost/?mock&stage=connected"));
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  const snapshot = { ...buildSnapshot(state), country_code: "DE" };
  emit("READY", snapshot);
  select(null, DMS.nova.id);
  let visible = true;
  const panel = giftPanel(DMS.nova, () => visible);
  assert(panel);
  const request = async (...args: Parameters<typeof route>) => route(...args);
  service.request.mockReset().mockImplementation(request);
  return { panel, state, request, snapshot, close: () => { visible = false; } };
}

test("the gift shortcut only opens once on the store, even before the dialog has mounted", () => {
  open();
  navigate("/shop");
  openGiftSelection();
  expect(useContributions.getState().modals).toHaveLength(0);
  navigate("/store");
  openGiftSelection();
  const [first] = useContributions.getState().modals;
  assert(first);
  navigate("/store");
  openGiftSelection();
  expect(useContributions.getState().modals).toEqual([first]);
  first.close();
  openGiftSelection();
  const [next] = useContributions.getState().modals;
  assert(next);
  first.close();
  expect(useContributions.getState().modals).toEqual([next]);
  navigate("/store?section=orbs");
  expect(useContributions.getState().modals).toHaveLength(0);
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["settings", "hidden", "blocked", "unverified", "provisional", "disconnected", "missing session", "logged out"])(
  "the store gift closes and cannot reopen while %s", (mode) => {
    const { state, snapshot } = open();
    navigate("/store");
    openGiftSelection();
    expect(useContributions.getState().modals).toHaveLength(1);
    switch (mode) {
      case "settings": openSettings("subscriptions"); break;
      case "hidden": setStreamerMode({ enabled: true }); break;
      case "blocked":
        vi.stubGlobal("location", new URL("http://localhost/?mock&gifts=blocked"));
        emit("READY", buildSnapshot(state));
        break;
      case "unverified": emit("USER_UPDATE", { id: ME.id, verified: false }); break;
      case "provisional": emit("USER_UPDATE", { id: ME.id, flags: 1 << 23 }); break;
      case "disconnected": emit("CONNECTION_CLOSED", null); break;
      case "missing session": emit("READY", { ...snapshot, auth_session_id_hash: null }); break;
      case "logged out": emit("LOGOUT", null); break;
    }
    expect(useContributions.getState().modals).toHaveLength(0);
    openGiftSelection();
    expect(useContributions.getState().modals).toHaveLength(0);
    expect(service.request).not.toHaveBeenCalled();
  });

test("store review never inherits the last DM, its note or consent, and buys only a shareable code", async () => {
  const { panel: conversation } = open();
  navigate("/store");
  const panel = storeGiftPanel(() => true);
  assert(panel);
  const [plan] = await giftPlans(panel, basicSKU);
  const quote = await quoteGift(panel, plan);
  const sale = new GiftPurchase(panel, quote, { style: 7 });
  expect(sale.matches(conversation)).toBe(false);
  await expect(sale.submit(conversation, accepted)).rejects.toThrow();
  await expect(new GiftPurchase(panel, quote, { style: 4, message: "DM only" }).submit(panel, accepted)).rejects.toThrow();
  await expect(sale.submit(panel, { ...accepted, immediate: false })).rejects.toThrow();
  expect(service.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
  await sale.submit(panel, accepted);
  expect(service.request.mock.calls.filter(([method]) => method !== "GET")).toEqual([
    ["POST", `/store/skus/${basicSKU}/purchase`, null, expect.objectContaining({
      gift: true, sku_subscription_plan_id: plan.id, load_id: quote.loadId, gift_info_options: { gift_style: 7, reward_sku_ids: [] },
    })],
  ]);
  expect(sale.code).toMatch(/^[a-z0-9]{16}$/i);
});

test.each(["dismiss", "leave and return", "reauthenticate"])("a store approval cannot survive %s during price revalidation", async (mode) => {
  const { request } = open();
  navigate("/store");
  let visible = true;
  const panel = storeGiftPanel(() => visible);
  assert(panel);
  const [plan] = await giftPlans(panel, nitroSKU);
  const sale = new GiftPurchase(panel, await quoteGift(panel, plan), { style: 4 });
  service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
    const response = await request(...args);
    if (args[1].endsWith("/purchase")) {
      if (mode === "dismiss") visible = false;
      if (mode === "leave and return") { navigate("/shop"); navigate("/store"); }
      if (mode === "reauthenticate") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    }
    return response;
  });
  await expect(sale.submit(panel, accepted)).rejects.toThrow();
  expect(charges()).toEqual([]);
  expect(pendingGift(panel)).toBeUndefined();
});

test("only a reopened store gift can settle its pending payment, without charging again", async () => {
  const { panel: conversation, request } = open();
  navigate("/store");
  const panel = storeGiftPanel(() => true);
  assert(panel);
  const [plan] = await giftPlans(panel, nitroSKU);
  const quote = await quoteGift(panel, plan);
  service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
    if (charge(args)) return { status: 202, body: { payment_id: paymentId } };
    if (args[1] === `/users/@me/billing/payments/${paymentId}`) return { status: 200, body: {
      id: paymentId, status: 1, user_id: ME.id, sku_id: nitroSKU, flags: 1, currency: quote.preview.currency,
      amount: quote.preview.amount, amount_refunded: 0,
    } };
    return request(...args);
  });
  const sale = new GiftPurchase(panel, quote, { style: 4 });
  await sale.submit(panel, accepted);
  await expect(sale.check(conversation)).rejects.toThrow();
  navigate("/shop");
  navigate("/store");
  const reopened = storeGiftPanel(() => true);
  assert(reopened);
  expect(pendingGift(reopened)).toBe(sale);
  await expect(new GiftPurchase(reopened, quote, { style: 4 }).submit(reopened, accepted)).rejects.toThrow();
  await sale.check(reopened);
  expect(sale.state).toBe("complete");
  expect(pendingGift(reopened)).toBeUndefined();
  expect(charges()).toHaveLength(1);
});

test("a sidekick gift targets only that friend and expires when the background conversation changes", () => {
  const scene = open();
  const friend = U.nova;
  emit("RELATIONSHIP_ADD", { type: 1, id: friend.id, user: friend });
  select(null, null);
  expect(giftPanel(DMS.nova, () => true)).toBeUndefined();
  expect(giftPanel(DMS.nova, () => true, ME.id)).toBeUndefined();
  const panel = giftPanel(DMS.nova, () => true, friend.id);
  assert(panel);
  expect(panel.recipientId).toBe(friend.id);
  select(null, DMS.nova.id);
  expect(() => panel.assertCurrent()).toThrow();
  scene.close();
  expect(service.request).not.toHaveBeenCalled();
});

async function review() {
  const scene = open();
  const choices = await giftPlans(scene.panel, nitroSKU);
  const quarter = choices.find((plan) => plan.months === 3);
  assert(quarter);
  const quote = await quoteGift(scene.panel, quarter);
  const sale = new GiftPurchase(scene.panel, quote, { style: 6, message: "Happy birthday!", emoji: { name: "party" }, soundId: "123" });
  return { ...scene, quote, sale };
}

test("one deliberate charge is for the reviewed Nitro gift and never buys a subscription or sends a DM", async () => {
  const { panel, sale, quote } = await review();
  expect(charges()).toEqual([]);
  await expect(sale.submit(panel, { ...accepted, immediate: false })).rejects.toThrow();
  await expect(sale.submit(panel, { ...accepted, statutory: true })).rejects.toThrow();
  expect(charges()).toEqual([]);
  const first = sale.submit(panel, accepted);
  await expect(new GiftPurchase(panel, quote, { style: 5 }).submit(panel, accepted)).rejects.toThrow();
  await first;
  await expect(sale.submit(panel, accepted)).rejects.toThrow();
  expect(service.request.mock.calls.filter(([method]) => method !== "GET")).toEqual([
    ["POST", `/store/skus/${nitroSKU}/purchase`, null, expect.objectContaining({
      gift: true, quantity: 1, expected_amount: 2849, expected_currency: "usd", payment_source_id: quote.source?.id,
      load_id: quote.loadId, sku_subscription_plan_id: "642251038925127690", apply_wallet_balance: false,
      gift_info_options: { gift_style: 6, reward_sku_ids: [], recipient_id: U.nova.id, custom_message: "Happy birthday!", emoji_name: "party", sound_id: "123" },
    })],
  ]);
  expect(sale.state).toBe("complete");
  expect(sale.code).toMatch(/^[a-z0-9]{16}$/i);
  expect(pendingGift(panel)).toBeUndefined();
});

test.each([200, 3000])("wallet balance %i covers part or all of a gift and sends exactly the reviewed legs", async (balance) => {
  const { panel, quote, state } = await review();
  state.gameCommerce.walletBalance = balance;
  const withBalance = await quoteGift(panel, quote.plan, quote.source?.id, true);
  const sale = new GiftPurchase(panel, withBalance, { style: 4 });
  await sale.submit(panel, accepted);
  expect(sale.state).toBe("complete");
  const wallet = Math.min(balance, 2849);
  const expected = [{ amount: wallet, payment_gateway: 10 }];
  if (balance < 2849) expected.push({ amount: 2849 - wallet, payment_gateway: 1 });
  expect(charges()[0][3]).toMatchObject({ expected_amount: 2849, apply_wallet_balance: true, expected_payment_legs: expected });
  expect(charges()[0][3].payment_source_id).toBe(balance < 2849 ? quote.source?.id : undefined);
  expect(state.gameCommerce.walletBalance).toBe(balance - wallet);
});

test("a smaller wallet balance changes the charge even if the total price stays the same", async () => {
  const { panel, quote, state } = await review();
  const withBalance = await quoteGift(panel, quote.plan, quote.source?.id, true);
  state.gameCommerce.walletBalance--;
  const sale = new GiftPurchase(panel, withBalance, { style: 4 });
  await expect(sale.submit(panel, accepted)).rejects.toBeInstanceOf(GiftPriceChanged);
  expect(charges()).toEqual([]);
});

test("Basic pricing uses the selected source's gift amount, never country subscriber or agreement prices", async () => {
  const { panel, request } = open();
  service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
    const response = await request(...args);
    if (!args[1].endsWith("/subscription-plans")) return response;
    const price = { country_prices: { prices: [{ amount: 3041, currency: "eur" }] }, payment_source_prices: { "123": [{ amount: 3799, currency: "cad" }] } };
    const row = { sku_id: basicSKU, interval: 2, interval_count: 1, prices: { "1": price }, currency: "usd", price: 2999 };
    return { status: 200, body: [{ ...row, id: "1024422698568122368" }, { ...row, id: "8888" },
      { ...row, interval: 1, id: "978380692553465866", prices: { "0": price } }] };
  });
  expect(await giftPlans(panel, basicSKU)).toEqual([expect.objectContaining({ amount: 3041, months: 12, currency: "eur" })]);
  expect(await giftPlans(panel, basicSKU, "123")).toEqual([expect.objectContaining({ amount: 3799, currency: "cad" })]);
});

test.each(["price", "currency", "plan", "source", "source disabled", "quantity", "sku", "subtotal", "wallet", "tax", "total"])(
  "%s change or mismatch between review and submission requires new approval", async (mode) => {
    const { sale, panel, quote, request } = await review();
    service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
      const response = await request(...args);
      if (args[1].endsWith("/payment-sources") && mode === "source") {
        return { status: 200, body: [{ ...quote.source, last_4: "9999" }] };
      }
      if (!args[1].endsWith("/purchase") || args[0] !== "GET") return response;
      const item = { ...quote.preview.invoice_items?.[0] };
      const invoice = { ...quote.preview, total: quote.preview.amount, invoice_items: [item] };
      switch (mode) {
        case "price": invoice.amount = invoice.total = invoice.subtotal = item.amount = 2999; break;
        case "currency": invoice.currency = "eur"; break;
        case "plan": item.subscription_plan_id = "511651885459963904"; break;
        case "source disabled": invoice.checkout_context = { payment_sources: [{ id: String(quote.source?.id), enabled: false }] }; break;
        case "quantity": item.quantity = 2; break;
        case "sku": item.sku_id = basicSKU; break;
        case "subtotal": invoice.subtotal++; break;
        case "tax": invoice.tax = 30; break;
        case "total": invoice.total++; break;
        case "wallet": invoice.apply_wallet_balance = true; break;
      }
      return { status: 200, body: invoice };
    });
    const result = sale.submit(panel, accepted);
    if (mode === "price" || mode === "source") await expect(result).rejects.toBeInstanceOf(GiftPriceChanged);
    else await expect(result).rejects.toThrow();
    expect(charges()).toEqual([]);
    expect(pendingGift(panel)).toBeUndefined();
  });

test.each(["dismiss", "switch", "block", "changed peer", "unverified", "same account reconnected"])(
  "a late quote after %s cannot submit or leave a pending payment", async (mode) => {
    const { sale, panel, close, snapshot, request } = await review();
    service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
      const response = await request(...args);
      if (args[1].endsWith("/purchase")) switch (mode) {
        case "dismiss": close(); break;
        case "switch": select(null, null); break;
        case "block": emit("RELATIONSHIP_ADD", { type: 2, id: U.nova.id, user: U.nova }); break;
        case "changed peer": emit("CHANNEL_UPDATE", { ...DMS.nova, recipient_ids: [U.kai.id], recipients: [U.kai] }); break;
        case "unverified": emit("USER_UPDATE", { id: ME.id, verified: false }); break;
        case "same account reconnected": emit("READY", snapshot); select(null, DMS.nova.id); break;
      }
      return response;
    });
    await expect(sale.submit(panel, accepted)).rejects.toThrow();
    expect(charges()).toEqual([]);
    expect(pendingGift(panel)).toBeUndefined();
  });

test("inconsistent recipient data, provisional users, overlong notes and mismatched panels are rejected", async () => {
  const { sale, quote, panel } = await review();
  expect(giftRecipient({ ...DMS.nova, recipient_ids: [U.kai.id], recipients: [U.nova] })).toBeUndefined();
  emit("USER_UPDATE", { id: U.nova.id, flags: 1 << 23 });
  expect(giftRecipient(DMS.nova)).toBeUndefined();
  emit("USER_UPDATE", { id: U.nova.id, flags: 0 });
  await expect(sale.submit({ ...panel, recipientId: U.kai.id }, accepted)).rejects.toThrow();
  await expect(new GiftPurchase(panel, quote, { style: 7, message: "a".repeat(191) }).submit(panel, accepted)).rejects.toThrow();
  expect(charges()).toEqual([]);
});

test.each(["timeout", "gateway", "pending", "500", "foreign", "recipient", "revoked", "recurring", "malformed"])("%s never reveals or redelivers the wrong code or repeats a charge", async (mode) => {
  const { panel, quote, sale, request } = await review();
  service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
    if (!charge(args)) return request(...args);
    if (mode === "timeout") throw new Error("connection lost");
    if (mode === "gateway") emit("GIFT_CODE_CREATE", { code: giftCode, sku_id: nitroSKU, user: ME });
    if (mode === "foreign") return { status: 200, body: { gift_code: { code: giftCode, user: U.kai } } };
    if (mode === "recipient") return { status: 200, body: { gift_code: { code: giftCode, recipient_id: U.kai.id } } };
    if (mode === "revoked") return { status: 200, body: { gift_code: { code: giftCode, revoked: true } } };
    if (mode === "recurring") return { status: 200, body: { gift_code: { code: giftCode, gift_subscription_agreement: { renews: true } } } };
    if (mode === "malformed") return { status: 200, body: { gift_code: `${giftCode}/untrusted` } };
    return { status: mode === "500" ? 503 : mode === "gateway" ? 200 : 202, body: mode === "gateway" ? {} : { gift_code: giftCode } };
  });
  await sale.submit(panel, accepted).catch(() => undefined);
  expect(sale.code).toBeUndefined();
  expect(pendingGift(panel)?.state).toBe("pending");
  const reopened = giftPanel(DMS.nova, () => true);
  assert(reopened);
  await expect(new GiftPurchase(reopened, quote, { style: 4 }).submit(reopened, accepted)).rejects.toThrow();
  expect(charges()).toHaveLength(1);
  expect(JSON.stringify(pendingGift(reopened))).not.toMatch(/Happy birthday|last_4|PrivateGift/);
});

test("status checks match the payment, owner, product and amount without charging again", async () => {
  const { panel, sale, quote, request } = await review();
  const payment = { id: paymentId, status: 1, user_id: ME.id, payment_source_id: quote.source?.id, sku_id: nitroSKU,
    amount: quote.preview.amount, amount_refunded: 0, currency: "usd", flags: 1 };
  let current = payment;
  service.request.mockImplementation(async (...args: Parameters<typeof route>) => {
    if (charge(args)) return { status: 202, body: { payment_id: paymentId } };
    if (args[1] === `/users/@me/billing/payments/${paymentId}`) return { status: 200, body: current };
    return request(...args);
  });
  await sale.submit(panel, accepted);
  for (const change of [{ id: "8" }, { user_id: U.kai.id }, { amount: 0 }, { sku_id: basicSKU }, { flags: 0 }, { payment_source_id: "12" }]) {
    current = { ...payment, ...change };
    await expect(sale.check(panel)).rejects.toThrow();
    expect(sale.state).toBe("pending");
  }
  current = payment;
  await sale.check(panel);
  expect(sale.state).toBe("complete");
  expect(sale.code).toBeUndefined();
  expect(charges()).toHaveLength(1);
  expect(pendingGift(panel)).toBeUndefined();
});

test.each([
  ["a month of Nitro carries the chosen free item", nitroSKU, 1, ["77"]],
  ["Nitro Basic carries none", basicSKU, 1, []],
] as const)("%s", async (_name, sku, months, reward_sku_ids) => {
  const { panel } = open();
  const plan = (await giftPlans(panel, sku)).find((row) => row.months === months);
  assert(plan);
  const sale = new GiftPurchase(panel, await quoteGift(panel, plan), { style: 4, rewardSkuId: "77" });
  await sale.submit(panel, accepted).catch(() => undefined);
  expect(charges()).toHaveLength(1);
  expect(charges()[0][3]).toMatchObject({ gift_info_options: { reward_sku_ids } });
});
