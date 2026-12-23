import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { giftBilling, parseGiftCode, previewGiftDetails, redeemInventoryCard, resolveChatGift, resolveInventoryGift } from "./giftRedemption";
import { privatePanelSession } from "./privatePanelSession";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const id = "100000000000000001", channel = "100000000000000003", code = "MOCK1234GIFT";
const sku = { id: "521847234246082599", application_id: "521842831262875670", name: { default: "Nitro" } };
const gift = { code, application_id: sku.application_id, sku_id: sku.id, store_listing: { sku },
  uses: 0, max_uses: 1, user: { id: "100000000000000002", username: "Rowan" },
  subscription_plan: { id: "511651880837840896", interval_count: 1, interval: 1, sku_id: sku.id }, gift_subscription_agreement: null };
const path = `/entitlements/gift-codes/${code}`;
const ok = (body: unknown) => ({ status: 200, body });
const open = () => privatePanelSession(() => true);
function ready() {
  emit("READY", { user: { id, username: "current", verified: true }, auth_session_id_hash: "hash", guilds: [], session_id: "gifts" });
}
function replaceLogin() { emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" }); }

beforeEach(ready);
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test.each([
  [" WUMP-ABcdE-FGHJK-MN234 ", "ABcdEFGHJKMN234"], ["https://discord.gift/MOCK-1234-GIFT", code],
  ["discord.com/gifts/AbcD-eFGH-JKMN-PQRS", "AbcDeFGHJKMNPQRS"],
  ["https://discordapp.com/gifts/AbcDeFGHJKMNPQRSTUVWXy23", "AbcDeFGHJKMNPQRSTUVWXy23"],
])("parses printed and linked gifts without changing case: %s", (input, expected) => expect(parseGiftCode(input)).toBe(expected));

test.each(["", "../MOCK1234GIFT", "https://discord.gift.example.org/MOCK1234GIFT", "https://discord.gift/%2e%2e/MOCK1234GIFT", "MOCK1234GIFT?bad=1", "WUMP-AB0dE-FGHJK-MN234"])("does not resolve a malformed gift: %s", async (input) => {
  await expect(resolveInventoryGift(open(), input, false)).rejects.toMatchObject({ code: 10038 });
  expect(native.request).not.toHaveBeenCalled();
});

test("previewing a chat gift needs no agreement, uses only server sender and asset IDs, and grants no claim", () => {
  const raw = { ...gift, gift_subscription_agreement: undefined, user: { ...gift.user, global_name: "Rose" },
    store_listing: { sku, thumbnail: { id: "123" } }, entitlement_branches: ["123", "456"], gift_style: 6, max_uses: 3, uses: 1 };
  const details = previewGiftDetails(raw, code);
  expect(details).toMatchObject({ name: "Nitro", image: "123", sender: "Rose", senderId: gift.user.id, styled: true, style: 6,
    branches: ["123", "456"], uses: 1, maxUses: 3, claimed: false, promotion: false, plan: { count: 1, monthly: true } });
  expect(details).not.toHaveProperty("accept");
  expect(details).not.toHaveProperty("code");
  const anonymous = previewGiftDetails({ ...raw, user: null, user_id: id, promotion: { id: "12" },
    store_listing: { sku, thumbnail: { id: "https://example.org" } } }, code);
  expect(anonymous.promotion).toBe(true);
  expect(anonymous.senderId).toBeUndefined();
  expect(anonymous.image).toBeUndefined();
  expect(native.request).not.toHaveBeenCalled();
});

test.each([{ revoked: true }, { flags: "4" }, { redeemed: 1 }, { user: { id: "?" } }, { entitlement_branches: ["x"] },
  { store_listing: { sku: { ...sku, type: 42 } } }, { subscription_plan: { ...gift.subscription_plan, id: "?" } }])(
  "malformed and revoked previews cannot become claims: %o", async (changes) => {
    const raw = { ...gift, ...changes };
    expect(() => previewGiftDetails(raw, code)).toThrow();
    native.request.mockResolvedValueOnce(ok(raw));
    await expect(resolveChatGift(open(), code, channel)).rejects.toMatchObject({ code: 10038 });
    expect(native.request).toHaveBeenCalledTimes(1);
  });

test.each(["", "a".repeat(129), "abc-def", "test/", "x?y", " a"])("chat requires an already canonical opaque code: %s", async (input) => {
  await expect(resolveChatGift(open(), input, channel)).rejects.toMatchObject({ code: 10038 });
  expect(native.request).not.toHaveBeenCalled();
});

test.each(["x", code, "WUMP" + "0".repeat(124)])("chat preserves the opaque code and only submits its authorized channel after confirmation: %s", async (input) => {
  native.request.mockResolvedValueOnce(ok({ ...gift, code: input })).mockResolvedValueOnce(ok({ sku_id: sku.id, user_id: id }));
  const result = await resolveChatGift(open(), input, channel);
  if (result.kind !== "gift") throw new Error("Expected gift");
  const url = `/entitlements/gift-codes/${input}`;
  expect(native.request.mock.calls).toEqual([["GET", url, {
    with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: ["true"],
  }, undefined]]);
  await result.accept();
  expect(native.request.mock.calls.slice(1)).toEqual([["POST", `${url}/redeem`, null, { channel_id: channel, gateway_checkout_context: null }]]);
});

test("chat and inventory cannot submit a concurrent claim for the same gift", async () => {
  native.request.mockResolvedValueOnce(ok(gift)).mockResolvedValueOnce(ok(gift)).mockResolvedValueOnce(ok({ sku_id: sku.id }));
  const chat = await resolveChatGift(open(), code, channel);
  const inventory = await resolveInventoryGift(open(), code, false);
  if (chat.kind !== "gift" || inventory.kind !== "gift") throw new Error("Expected gift");
  const sent = chat.accept();
  await expect(inventory.accept()).rejects.toMatchObject({ code: 50051 });
  await sent;
  expect(native.request.mock.calls.map(([verb]) => verb)).toEqual(["GET", "GET", "POST"]);
});

test("claim rechecks verification and premium status at submit even if the session has not changed", async () => {
  native.request.mockResolvedValueOnce(ok({ ...gift, flags: 2 }));
  const result = await resolveChatGift(open(), code, channel);
  if (result.kind !== "gift") throw new Error("Expected gift");
  emit("USER_UPDATE", { id, verified: false });
  await expect(result.accept()).rejects.toMatchObject({ code: 40002 });
  emit("USER_UPDATE", { id, verified: true, premium_type: 3 });
  await expect(result.accept()).rejects.toMatchObject({ code: 100023 });
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("a required payment source is never looked up or supplied", async () => {
  native.request.mockResolvedValueOnce(ok({ ...gift, flags: 1 }));
  const result = await resolveInventoryGift(open(), code, false);
  if (result.kind !== "gift") throw new Error("Expected gift");
  await expect(result.accept()).rejects.toThrow();
  expect(native.request.mock.calls.map(([verb]) => verb)).toEqual(["GET"]);
});

test("a stale chat message cannot authorize a claim or receive an in-flight success", async () => {
  let visible = true;
  const session = privatePanelSession(() => visible);
  native.request.mockResolvedValueOnce(ok(gift)).mockResolvedValueOnce(ok(gift)).mockImplementationOnce(async () => {
    visible = false;
    return ok({ sku_id: sku.id });
  });
  const a = await resolveChatGift(session, code, channel);
  if (a.kind !== "gift") throw new Error("Expected gift");
  visible = false;
  await expect(a.accept()).rejects.toMatchObject({ name: "AbortError" });
  visible = true;
  const b = await resolveChatGift(session, code, channel);
  if (b.kind !== "gift") throw new Error("Expected gift");
  await expect(b.accept()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.map(([verb]) => verb)).toEqual(["GET", "GET", "POST"]);
});

test.each([null, {}, gift, { sku_id: "42" }, { sku_id: sku.id, user_id: "42" }, { sku_id: sku.id, application_id: "42" },
  { sku_id: sku.id, deleted: true }, { sku_id: sku.id, denied: true, message: path }])(
  "an unconfirmed or mismatched entitlement neither confirms nor replays a claim: %o", async (receipt) => {
    native.request.mockResolvedValueOnce(ok(gift)).mockResolvedValueOnce(ok(receipt));
    const result = await resolveChatGift(open(), code, channel);
    if (result.kind !== "gift") throw new Error("Expected gift");
    await expect(result.accept()).rejects.toThrow("Invalid gift redemption response");
    await expect(result.accept()).rejects.toMatchObject({ code: 50051 });
    expect(native.request).toHaveBeenCalledTimes(2);
  });

test("resolving never spends the gift, and concurrent or repeated confirmations cannot replay a redemption", async () => {
  native.request.mockResolvedValueOnce(ok(gift)).mockResolvedValueOnce(ok({ sku_id: sku.id }));
  const result = await resolveInventoryGift(open(), code, false);
  expect(native.request.mock.calls).toEqual([["GET", path, {
    with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: ["true"],
  }, undefined]]);
  if (result.kind !== "gift") throw new Error("Expected gift");
  const accepted = result.accept();
  await expect(result.accept()).rejects.toMatchObject({ code: 50051 });
  await accepted;
  await expect(result.accept()).rejects.toMatchObject({ code: 50051 });
  expect(native.request.mock.calls.slice(1)).toEqual([["POST", `${path}/redeem`, null, { channel_id: null, gateway_checkout_context: null }]]);
});

test("a promotion exposes only the official handoff, never the gift acceptance action", async () => {
  native.request.mockResolvedValueOnce(ok({ code, promotion: { id: "1" } }));
  expect(await resolveInventoryGift(open(), code, false)).toEqual({ kind: "promotion", url: `https://discord.com/billing/promotions/${code}` });
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("retrieves a missing gift agreement once and never guesses a renewal", async () => {
  const unknown = ok({ ...gift, gift_subscription_agreement: undefined });
  native.request.mockResolvedValueOnce(unknown).mockResolvedValueOnce(ok({ ...gift, gift_subscription_agreement: { renews: true } }))
    .mockResolvedValue(unknown);
  expect(await resolveInventoryGift(open(), code, false)).toMatchObject({ kind: "gift", gift: { plan: { agreement: true } } });
  await expect(resolveInventoryGift(open(), code, false)).rejects.toMatchObject({ code: 10038 });
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "GET", "GET"]);
});

test.each([{ code: "ABCD1234EFGH" }, { sku_id: "42" }, { subscription_plan_id: "42" }, { expires_at: "bad" }, { gift_subscription_agreement: {} }])("rejects mismatched details and malformed agreements: %o", async (override) => {
  native.request.mockResolvedValueOnce(ok({ ...gift, ...override }));
  await expect(resolveInventoryGift(open(), code, false)).rejects.toMatchObject({ code: 10038 });
  expect(native.request).toHaveBeenCalledTimes(1);
});

test.each([[{ uses: 1 }, 50050], [{ flags: 4, user: { id } }, 50054], [{ redeemed: true }, 50051], [{ expires_at: "2020-12-01T10:00:00Z" }, 10038]] as const)("prevents unusable gifts from reaching the POST: %o", async (override, expected) => {
  native.request.mockResolvedValueOnce(ok({ ...gift, ...override }));
  const result = await resolveInventoryGift(open(), code, false);
  if (result.kind !== "gift") throw new Error("Expected gift");
  await expect(result.accept()).rejects.toMatchObject({ code: expected });
  expect(native.request).toHaveBeenCalledTimes(1);
});

test.each(["close", "auth", "ready", "disconnect"])("invalidates an open gift on %s", async (event) => {
  let mounted = true;
  native.request.mockResolvedValueOnce(ok(gift));
  const result = await resolveInventoryGift(privatePanelSession(() => mounted), code, false);
  if (result.kind !== "gift") throw new Error("Expected gift");
  if (event === "close") mounted = false;
  if (event === "auth") replaceLogin();
  if (event === "ready") ready();
  if (event === "disconnect") emit("CONNECTION_CLOSED", null);
  await expect(result.accept()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("concurrent mounts see the same failure and a retry or write forces a fresh read", async () => {
  const panel = open();
  native.request.mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce(ok(gift))
    .mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok({ ...gift, redeemed: true }));
  const resolve = () => resolveInventoryGift(panel, code, false);
  const a = resolve(), b = resolve();
  await Promise.all([a, b].map((p) => expect(p).rejects.toMatchObject({ status: 503 })));
  const before = resolve();
  await panel.request("DELETE", `/users/@me/entitlements/gift-codes/${code}`);
  expect(await resolve()).toMatchObject({ gift: { redeemed: true } });
  expect(await before).toMatchObject({ gift: { redeemed: false } });
  expect(native.request.mock.calls.map(([verb]) => verb)).toEqual(["GET", "GET", "DELETE", "GET"]);
});

test("discards private success and failure replies after same-hash replacement", async () => {
  for (const status of [200, 400]) {
    native.request.mockImplementationOnce(async () => { replaceLogin(); return { status, body: gift }; });
    await expect(resolveInventoryGift(open(), code, false)).rejects.toMatchObject({ name: "AbortError" });
  }
});

test("does not leak URLs or server details on denial and never retries a failed acceptance automatically", async () => {
  native.request.mockResolvedValueOnce(ok(gift)).mockResolvedValueOnce({ status: 400, body: { code: 50050, message: path, gift } });
  const result = await resolveInventoryGift(open(), code, false);
  if (result.kind !== "gift") throw new Error("Expected gift");
  const failure = result.accept();
  await expect(failure).rejects.toMatchObject({ status: 400, code: 50050 });
  await expect(failure).rejects.not.toThrow(code);
  await expect(failure).rejects.toHaveProperty("body", { code: 50050 });
  expect(native.request).toHaveBeenCalledTimes(2);
});

test("checks a wallet PIN first only when enabled and falls back on invalid cards, not on server errors", async () => {
  native.request.mockResolvedValueOnce(ok({ amount: 2500, currency: "USD" }))
    .mockResolvedValueOnce({ status: 400, body: { code: 50035 } }).mockResolvedValueOnce(ok(gift));
  expect(await resolveInventoryGift(open(), " mock-Gift card ", true)).toEqual({ kind: "card", initial: "mock-Gift card" });
  expect(native.request.mock.calls).toEqual([["POST", "/billing/gift-card/view", null, { pin: "MOCKGIFTCARD" }]]);
  expect(await resolveInventoryGift(open(), code, true)).toMatchObject({ kind: "gift" });
  for (const status of [401, 403, 429, 503]) {
    native.request.mockResolvedValueOnce({ status });
    await expect(resolveInventoryGift(open(), code, true)).rejects.toMatchObject({ status });
  }
  expect(native.request.mock.calls.filter(([verb]) => verb === "GET")).toHaveLength(1);
});

test("payment eligibility uses the last default source independently of the explicit store country", async () => {
  const sources = [{ default: true, country: "NL" }, { default: true, country: "RU", billing_address: { country: "DE", postal_code: "12345" } }];
  native.request.mockResolvedValue(ok(sources));
  const billing = await giftBilling(open(), { country: "US", set_at: "2026-01-01" });
  expect(billing).toEqual({ blocked: true, country: "US", euro: false, postalCode: "12345" });
  await expect(redeemInventoryCard(open(), billing, code, "12345", "")).rejects.toMatchObject({ code: 10038 });
  expect(await giftBilling(open(), { country: "US" })).toMatchObject({ country: "DE", euro: true, blocked: true });
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("requires a euro billing country or a postal code and never sends both", async () => {
  const euro = { blocked: false, euro: true, country: "NL", postalCode: "" };
  const us = { ...euro, euro: false, country: "US" };
  const receipt = { amount: 2500, currency: "USD" };
  native.request.mockResolvedValue(ok(receipt));
  await expect(redeemInventoryCard(open(), euro, code, "12345", "US")).rejects.toMatchObject({ code: 10038 });
  await expect(redeemInventoryCard(open(), us, code, " ", "NL")).rejects.toMatchObject({ code: 10038 });
  expect(await redeemInventoryCard(open(), euro, "mock-1234 GiFt", "12345", "DE")).toEqual(receipt);
  expect(await redeemInventoryCard(open(), us, code, " 12345 ", "DE")).toEqual(receipt);
  expect(native.request.mock.calls).toEqual([
    ["POST", "/billing/gift-card/redeem", null, { pin: code, country_code: "DE" }],
    ["POST", "/billing/gift-card/redeem", null, { pin: code, postal_code: "12345" }],
  ]);
});
