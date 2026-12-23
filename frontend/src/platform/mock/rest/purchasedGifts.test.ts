import { afterEach, assert, expect, test, vi } from "vitest";
import type { PaymentSource } from "@/views/billing/data";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { isRecord } from "./core";

const nitro = "521847234246082599", basic = "978380684370378762";
const quarter = "642251038925127690", basicYear = "1024422698568122368";
const inventory = "/users/@me/entitlements/gifts", codes = "/users/@me/entitlements/gift-codes";
const loadId = "bfad1cc2-658f-4504-80f3-37bf12602a44";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function open(extra = "") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&stage=connected${extra}`));
  const { request } = await import("../index");
  const { appCall } = await import("../app");
  const { mockState } = await import("../state");
  const { ME, U } = await import("../fixtures/users");
  appCall("Boot", []);
  const get = (path: string) => request("GET", path, null, null);
  const resolve = (code: string) => request("GET", `/entitlements/gift-codes/${code}`, {
    with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: ["true"],
  }, null);
  const post = (sku: string, body: unknown) => request("POST", `/store/skus/${sku}/purchase`, null, body);
  const plans = (sku: string) => get(`/store/published-listings/skus/${sku}/subscription-plans`).body as BoostPlan[];
  const preview = (sku: string, plan: string, sourceId?: string) => get(`/store/skus/${sku}/purchase?gift=true&sku_subscription_plan_id=${plan}` +
    `&quantity=1&currency=usd&apply_wallet_balance=false&load_id=${loadId}` + (sourceId ? `&payment_source_id=${sourceId}` : ""));
  const sources = get("/users/@me/billing/payment-sources").body as PaymentSource[];
  const card = sources.find((source) => source.default && !source.invalid && source.type === 1);
  assert(card);
  const body = { gift: true, sku_subscription_plan_id: quarter, quantity: 1, expected_amount: 2849, expected_currency: "usd",
    payment_source_id: card.id, payment_source_token: null, purchase_token: "3edb40c5-afcb-42cd-9614-c2010d777267", load_id: loadId,
    apply_wallet_balance: false, gift_info_options: { gift_style: 4, reward_sku_ids: [], recipient_id: U.nova.id, custom_message: "Happy birthday!" } };
  return { request, get, post, plans, preview, resolve, sources, card, body, state: mockState(), me: ME.id };
}

test("published gift prices quote the right term without exposing prepaid months for renewal", async () => {
  const { plans, preview, card } = await open();
  const terms = [...plans(nitro), ...plans(basic)];
  for (const [id, price] of Object.entries({ "511651880837840896": 999, [quarter]: 2849, "944037208325619722": 5499,
    "511651885459963904": 9999, "978380692553465866": 299, [basicYear]: 2999 })) {
    const plan = terms.find((row) => row.id === id);
    assert(plan);
    expect(plan.prices?.[1].country_prices.prices).toContainEqual(expect.objectContaining({ amount: price, currency: "usd" }));
    if (plan.interval_count > 1) expect(plan.prices?.[0]).toBeUndefined();
    else if (plan.sku_id === nitro) expect(plan.prices?.[0].country_prices.prices[0].amount).toBe(price);
    expect(preview(plan.sku_id, id).body).toMatchObject({ amount: price, total: price, subtotal: price, currency: "usd", tax: 0,
      apply_wallet_balance: false, checkout_context: { payment_sources: expect.arrayContaining([{ id: card.id, enabled: true }]) },
      invoice_items: [{ sku_id: plan.sku_id, subscription_plan_id: id, quantity: 1, amount: price, unit_price: price }] });
  }
  expect(preview(nitro, basicYear, card.id).status).toBe(400);
  expect(preview(basic, quarter).status).toBe(400);
});

test("a repeated gift checkout issues one revocable link and never changes personal Nitro or sends a DM", async () => {
  const { request, get, post, resolve, body, state, me } = await open();
  const before = get(inventory).body;
  assert(Array.isArray(before));
  const subscriptions = "/users/@me/billing/subscriptions?with_gift_subscription=true";
  const original = get(subscriptions);
  const messages = Array.from(state.messages.values(), (rows) => rows.length);
  const receipt = post(nitro, body);
  expect(receipt.status).toBe(200);
  assert(isRecord(receipt.body));
  const { gift_code } = receipt.body;
  expect(gift_code).toMatch(/^[a-zA-Z0-9]{16}$/);
  expect(post(nitro, body)).toEqual(receipt);
  expect(post(basic, { ...body, sku_subscription_plan_id: basicYear, expected_amount: 2999 }).status).toBe(409);
  expect(get(inventory).body).toEqual([...before, expect.objectContaining({ user_id: me, sku_id: nitro, gift_style: 4,
    subscription_plan: expect.objectContaining({ id: quarter, interval_count: 3 }), consumed: false, deleted: false })]);
  const path = `${codes}?sku_id=${nitro}&subscription_plan_id=${quarter}`;
  const links = get(path).body;
  assert(Array.isArray(links) && isRecord(links[0]) && typeof gift_code === "string");
  expect(links).toMatchObject([{ code: gift_code, user: { id: me }, sku_id: nitro, subscription_plan_id: quarter,
    gift_style: 4, uses: 0, max_uses: 1, gift_subscription_agreement: null }]);
  const details = resolve(gift_code).body;
  expect(details).toMatchObject({ code: gift_code, user: { id: me }, expires_at: links[0].expires_at, uses: 0, max_uses: 1,
    gift_style: 4, flags: 4, store_listing: { sku: { id: nitro, name: "Nitro" } },
    subscription_plan: { id: quarter, sku_id: nitro, interval: 1, interval_count: 3 } });
  expect(details).not.toHaveProperty("user.email");
  expect(details).not.toHaveProperty("user.phone");
  expect(details).not.toHaveProperty("subscription_plan.price");
  expect(JSON.stringify(details)).not.toContain(body.payment_source_id);
  expect(request("POST", `/entitlements/gift-codes/${gift_code}/redeem`, null,
    { channel_id: null, gateway_checkout_context: null }).body).toMatchObject({ code: 50054 });
  expect(get(subscriptions)).toEqual(original);
  expect(Array.from(state.messages.values(), (rows) => rows.length)).toEqual(messages);
  expect(request("DELETE", `${codes}/${gift_code}`, null, null).status).toBe(204);
  expect(get(path).body).toEqual([]);
  const replacement = request("POST", codes, null, { sku_id: nitro, subscription_plan_id: quarter, gift_style: 4 }).body;
  assert(isRecord(replacement) && typeof replacement.code === "string" && typeof replacement.expires_at === "string");
  expect(resolve(replacement.code).body).toMatchObject({ subscription_plan_id: quarter, user: { id: me } });
  expect(resolve(gift_code).status).toBe(404);
  expect(request("POST", `/entitlements/gift-codes/${gift_code}/redeem`, null,
    { channel_id: null, gateway_checkout_context: null }).status).toBe(404);
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(replacement.expires_at));
  expect(resolve(replacement.code).status).toBe(404);
});

test("wrong charge, plan, wallet and stale source cannot grant an offline gift", async () => {
  const { get, post, preview, card, sources, body, state } = await open("&gifts=empty");
  const wallet = sources.find((source) => source.type === 19);
  assert(wallet);
  expect(preview(nitro, quarter, card.id).status).toBe(200);
  for (const invalid of [{ gift: false }, { quantity: 2 }, { sku_subscription_plan_id: basicYear }, { expected_currency: "eur" },
    { expected_amount: 2848 }, { payment_source_id: wallet.id }, { apply_wallet_balance: true }, { purchase_token: "" },
    { load_id: "" }, { gift_info_options: { gift_style: 4, reward_sku_ids: [nitro] } }]) {
    expect(post(nitro, { ...body, ...invalid }).status).toBe(400);
  }
  const source = state.paymentSources.find((row) => row.id === card.id);
  assert(source);
  source.invalid = true;
  expect(post(nitro, body).status).toBe(400);
  expect(preview(nitro, quarter, card.id).status).toBe(400);
  expect(get(inventory).body).toEqual([]);
  expect(get(`${codes}?sku_id=${nitro}`).body).toEqual([]);
});

test("a split charge debits the gift card once and rejects a different split", async () => {
  const { get, post, body, state } = await open("&gifts=empty");
  const balance = state.gameCommerce.walletBalance;
  const split = { ...body, apply_wallet_balance: true, expected_payment_legs: [{ payment_gateway: 10, amount: balance }, { payment_gateway: 1, amount: 2849 - balance }] };
  state.gameCommerce.walletBalance--;
  expect(post(nitro, split).status).toBe(400);
  expect(get(inventory).body).toEqual([]);
  state.gameCommerce.walletBalance = balance;
  const receipt = post(nitro, split);
  expect(receipt.status).toBe(200);
  expect(post(nitro, split)).toEqual(receipt);
  expect(state.gameCommerce.walletBalance).toBe(0);
  expect(get(inventory).body).toHaveLength(1);
});

test("a pending gift settles by payment ID and stays out of inventory until confirmed", async () => {
  const { get, post, resolve, body, me } = await open("&gifts=nitro-pending");
  const before = structuredClone(get(inventory).body);
  assert(Array.isArray(before));
  const result = post(nitro, body);
  assert(result.status === 202 && isRecord(result.body));
  expect(post(nitro, body)).toEqual(result);
  expect(get(inventory).body).toEqual(before);
  expect(resolve("OfflineGift00010").status).toBe(404);
  const detail = `/users/@me/billing/payments/${result.body.payment_id}`;
  expect(get(detail).body).toMatchObject({ status: 1, sku_id: nitro, subscription_plan_id: quarter, amount: 2849, flags: 1, user_id: me });
  expect(get(detail).status).toBe(200);
  expect(resolve("OfflineGift00010").body).toMatchObject({ user: { id: me }, sku_id: nitro, subscription_plan_id: quarter });
  expect(get(inventory).body).toEqual([...before, expect.objectContaining({ sku_id: nitro, subscription_plan: expect.objectContaining({ id: quarter }) })]);
});

test("Basic gift price changes require the new total and keep the Basic SKU in inventory", async () => {
  const { get, post, preview, resolve, body, card, me } = await open("&gifts=nitro-price-change");
  const checkout = { ...body, sku_subscription_plan_id: basicYear, expected_amount: 2999, gift_info_options: { gift_style: null, reward_sku_ids: [] } };
  expect(preview(basic, basicYear, card.id).body).toMatchObject({ total: 2999 });
  expect(post(basic, checkout).status).toBe(400);
  expect(preview(basic, basicYear, card.id).body).toMatchObject({ total: 3099 });
  const result = post(basic, { ...checkout, expected_amount: 3099 });
  expect(result.status).toBe(200);
  const gifts = get(inventory).body;
  assert(Array.isArray(gifts) && isRecord(result.body));
  expect(gifts.at(-1)).toMatchObject({ user_id: me, sku: { id: basic }, sku_id: basic,
    subscription_plan: { id: basicYear, sku_id: basic, interval: 2 }, gift_style: null, consumed: false });
  assert(typeof result.body.gift_code === "string");
  expect(resolve(result.body.gift_code).body).toMatchObject({ store_listing: { sku: { id: basic, name: "Nitro Basic" } },
    subscription_plan: { id: basicYear, sku_id: basic, interval: 2, interval_count: 1 } });
  expect(resolve("OfflineGift00001").body).toMatchObject({ sku_id: basic, subscription_plan: null });
  expect(get(`${codes}?sku_id=${basic}&subscription_plan_id=${basicYear}`).body).toMatchObject([
    { code: result.body.gift_code, user: { id: me }, sku_id: basic, subscription_plan_id: basicYear },
  ]);
});
