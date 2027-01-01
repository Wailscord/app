import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PrivatePanelSession } from "./privatePanelSession";
import { claimGiftPromotion, fetchGiftPromotions, pendingPromotion, promotionRedemptionURL, promotionTier, rewardAccess, type PromotionTier } from "./giftPromotions";

const promo = {
  id: "42", promotion_type: 4, partner_id: "arcade", outbound_title: "Arcade",
  start_date: "2026-01-01T00:00:00Z", end_date: "2026-01-31T12:00:00Z",
  outbound_redemption_url_format: "https://arcade.example.com/redeem?code={code}",
};
const claim = { user_id: "1", code: "sample/+&=", promotion: promo };
const subscription = { user_id: "1", type: 1, status: 1, items: [{ plan_id: "511651880837840896", quantity: 1 }] };
const now = new Date("2026-01-30T00:00:00Z");

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { vi.useRealTimers(); });

function fixture({ active = [promo], claimed = [], subscriptions = [subscription], consumed = [], response = claim }: {
  active?: unknown[]; claimed?: unknown[]; subscriptions?: unknown[]; consumed?: unknown[]; response?: unknown;
} = {}) {
  async function respond<T>(method: string, path: string): Promise<T> {
    switch (`${method} ${path}`) {
      case "GET /promotions": return active as T;
      case "GET /users/@me/outbound-promotions/codes": return claimed as T;
      case "GET /users/@me/applications/521842831262875670/entitlements": return consumed as T;
      case "GET /users/@me/billing/subscriptions": return subscriptions as T;
      case "POST /outbound-promotions/42/claim": return response as T;
      default: throw new Error("Unexpected request");
    }
  }
  const session: PrivatePanelSession = { account: "1", assertCurrent: vi.fn(), request: respond };
  const request = vi.spyOn(session, "request");
  return { request, session, load: (tier: PromotionTier = "nitro") => fetchGiftPromotions(session, "fr", tier, "FR") };
}

test("claimed gifts outside the active list precede active cards and use the redemption deadline", async () => {
  const ended = { ...promo, id: "13", end_date: "2026-01-15T12:00:00Z" };
  const { request, load } = fixture({
    claimed: [claim, { ...claim, promotion: ended }, { ...claim, promotion: { ...promo, id: "52", promotion_type: 7 } },
      { ...claim, promotion: { ...promo, id: "71", partner_id: "youtube" } },
      { ...claim, user_id: "2", promotion: { ...promo, id: "72" } }],
    active: [{ ...promo, outbound_title: "Arcade FR", outbound_redemption_end_date: "2026-02-18T12:00:00Z" }, promo],
  });
  const { rows } = await load();
  expect(rows).toMatchObject([
    { id: "13", code: claim.code, redeemUntil: Date.parse("2026-02-14T12:00:00Z") },
    { id: "42", code: claim.code, title: "Arcade FR", redeemUntil: Date.parse("2026-02-18T12:00:00Z") },
  ]);
  expect(request).toHaveBeenCalledWith("GET", "/promotions", undefined, { locale: ["fr"], platform: ["0"] });
  expect(request).toHaveBeenCalledWith("GET", "/users/@me/outbound-promotions/codes", undefined, { locale: ["fr"] });
  expect(request).toHaveBeenCalledWith("GET", "/users/@me/applications/521842831262875670/entitlements", undefined, { exclude_consumed: ["false"] });
  expect(request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("consumed inbound offers, restricted partners, future, ended and recurring offers cannot enable the category", async () => {
  const { load } = fixture({
    consumed: [{ consumed: false, promotion_id: "43" }, { consumed: true, promotion_id: "42" }],
    active: [promo, { ...promo, id: "43", partner_id: "logitech" }, { ...promo, id: "44", promotion_type: 7 },
      { ...promo, id: "45", outbound_restricted_countries: ["FR"] }, { ...promo, id: "46", country_list_mode: "allowlist", allowed_countries: ["US"] },
      { ...promo, id: "47", end_date: now.toISOString() }, { ...promo, id: "48", start_date: "2026-01-31T06:00:00Z" },
      { ...promo, id: "49", promotion_type: 3 }, { ...promo, id: "../invalid" }],
  });
  expect((await load()).rows).toEqual([]);
});

test("a previous claim remains accessible after a downgrade without permitting another claim", async () => {
  const { session, load, request } = fixture({ claimed: [claim] });
  const inventory = await load("other");
  expect(inventory.rows[0].code).toBe(claim.code);
  await expect(claimGiftPromotion(session, inventory, inventory.rows[0])).rejects.toThrow("Unavailable promotion");
  expect(request.mock.calls.map(([, path]) => path)).toEqual(["/users/@me/outbound-promotions/codes"]);
});

test.each([
  { user_id: "2" }, { type: 2 }, { status: 6 }, { status: 8 }, { items: [{ plan_id: "978380692553465866" }] },
  { trial_id: "unknown", trial_ends_at: "2026-02-15T12:00:00Z" },
])("ineligible subscriptions never attempt a claim (%j)", async (changes) => {
  const { session, load, request } = fixture({ subscriptions: [{ ...subscription, ...changes }] });
  const inventory = await load();
  expect(inventory.eligible).toBe(false);
  await expect(claimGiftPromotion(session, inventory, inventory.rows[0])).rejects.toThrow("Unavailable promotion");
  expect(request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("group membership, fractional Nitro pauses and allowlisted trials follow the native exceptions", async () => {
  const user = { id: "1", username: "sample", discriminator: "0", avatar: null, global_name: null, premium_type: 2 };
  const tier = promotionTier({ ...user, premium_state: { premium_source: 4, premium_subscription_group_role: 2 } });
  expect((await fixture({ subscriptions: [] }).load(tier)).eligible).toBe(true);
  const fractional = promotionTier({ ...user, premium_state: { premium_source: 2 } });
  expect((await fixture({ subscriptions: [{ ...subscription, status: 8 }] }).load(fractional)).eligible).toBe(true);
  expect((await fixture({ subscriptions: [{ ...subscription, trial_id: "520373071933079552", trial_ends_at: "2026-03-01T00:00:00Z" }] }).load()).eligible).toBe(true);
});

test("only an explicit, current, unexpired claim posts, and a mismatched reply never reveals the code", async () => {
  const { session, request, load } = fixture({ response: { ...claim, promotion: { ...promo, id: "99" } } });
  const inventory = await load();
  const row = inventory.rows[0];
  await expect(claimGiftPromotion(session, inventory, row)).rejects.toThrow("Invalid promotion claim");
  vi.setSystemTime(row.claimUntil);
  await expect(claimGiftPromotion(session, inventory, row)).rejects.toThrow("Unavailable promotion");
  expect(request.mock.calls.filter(([method]) => method === "POST")).toEqual([["POST", "/outbound-promotions/42/claim"]]);
  vi.setSystemTime(now);
  const stale = fixture();
  const ready = await stale.load();
  const pending = claimGiftPromotion(stale.session, ready, ready.rows[0]);
  stale.session.assertCurrent = () => { throw new DOMException("Closed", "AbortError"); };
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

test("redemption encodes the code once and never uses it in an authority or an untrusted protocol", async () => {
  const { session, load } = fixture();
  const inventory = await load();
  const code = await claimGiftPromotion(session, inventory, inventory.rows[0]);
  const row = { ...inventory.rows[0], code, pageLink: "https://arcade.example.com/redeem" };
  expect(promotionRedemptionURL(row)?.href).toBe("https://arcade.example.com/redeem?code=sample%2F%2B%26%3D");
  expect(promotionRedemptionURL({ ...row, urlFormat: "" })?.href).toBe(row.pageLink);
  for (const urlFormat of ["javascript:alert(1)", "http://unsafe.test/", "https://{code}.example.com", "https://u:p@unsafe.test/",
    "https://localhost/", "https://a.test/\n{code}", "https://a.test/{code}?t={code}", "https://a.test:8080/{code}"]) {
    expect(promotionRedemptionURL({ ...row, urlFormat })).toBeNull();
  }
  vi.setSystemTime(row.redeemUntil);
  expect(promotionRedemptionURL(row)).toBeNull();
});

test("the notice names the oldest promotion after the last one seen", async () => {
  const { session } = fixture();
  const later = { ...promo, id: "50", start_date: "2026-01-20T00:00:00Z" }, sooner = { ...promo, id: "51", start_date: "2026-01-10T00:00:00Z" };
  expect(await pendingPromotion(session, [later, sooner], "FR", "42")).toBe("51");
  expect(await pendingPromotion(session, [promo, { ...later, flags: 128 }], "FR", "42")).toBeUndefined();
  expect(await pendingPromotion(session, [later], "FR", "50")).toBeUndefined();
});

test("partner rewards tell a trial that must be paid first from an account without Nitro", async () => {
  const access = (row: object, tier: PromotionTier = "nitro") => rewardAccess(fixture({ subscriptions: [{ ...subscription, ...row }] }).session, tier);
  expect(await access({})).toBe("claim");
  expect(await access({ trial_id: "77", trial_ends_at: "2026-02-20T00:00:00Z" })).toBe("blocked");
  expect(await access({ trial_id: "77", trial_ends_at: "2026-01-20T00:00:00Z" })).toBe("claim");
  expect(await access({ status: 4 })).toBe("upsell");
  expect(await access({}, "free")).toBe("upsell");
});
