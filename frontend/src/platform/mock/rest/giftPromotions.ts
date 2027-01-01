import { nitroMarketing, rewardMarketing } from "../fixtures/nitroMarketing";
import { mockPremiumState } from "../fixtures/nitroSubscription";
import { giftRewards } from "./shop";
import { ME, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, NOW, iso, sf } from "../util";
import { fail, notFound, ok, q1, type Route } from "./core";

const mode = new URLSearchParams(globalThis.location?.search).get("gifts");
const nitroCards = new URLSearchParams(globalThis.location?.search).get("nitro-cards") === "1";
const credit = new URLSearchParams(globalThis.location?.search).get("credits") ?? (mockPremiumState() ? "active" : null);
const giftEnding = new URLSearchParams(globalThis.location?.search).get("nitro") === "giftending";
const available = mode === "promotions" || mode === "claimed" || mode === "promo-failed";
const active = {
  id: sf(NOW - DAY, 74), promotion_type: 4, partner_id: "mock_arcade",
  start_date: iso(NOW - DAY), end_date: iso(NOW + 14 * DAY), outbound_redemption_end_date: iso(NOW + 28 * DAY),
  outbound_title: "One month of Arcade Plus",
  outbound_terms_and_conditions: "For new Arcade Plus members only. [Offer terms](https://arcade.example.invalid/terms)",
  outbound_redemption_modal_body: "Use your code on Arcade to get one month of Arcade Plus.",
  outbound_redemption_url_format: "https://arcade.example.invalid/redeem?code={code}",
};
const ended = {
  id: sf(NOW - 16 * DAY, 75), promotion_type: 4, partner_id: "mock_sound",
  start_date: iso(NOW - 16 * DAY), end_date: iso(NOW - 2 * DAY),
  outbound_title: "Three months of Soundwave",
  outbound_terms_and_conditions: "One code per account. *Available to new members only.*",
  outbound_redemption_modal_body: "Enter your code on Soundwave to start listening.",
  outbound_redemption_page_link: "https://soundwave.example.invalid/redeem",
};
const claims = new WeakMap<MockState, string>();

function credits() {
  if (giftEnding) return [{ id: sf(NOW - 28 * DAY, 87), sku_id: "521847234246082599", type: 6, consumed: false, parent_id: sf(NOW - 28 * DAY, 80),
    starts_at: iso(NOW - 28 * DAY), ends_at: iso(NOW + 2 * DAY) }];
  if (!credit) return [];
  const month = (sequence: number, plan: string, sku: string) => ({ id: sf(NOW - DAY, sequence), sku_id: sku, type: 1, consumed: false, parent_id: sf(NOW - DAY, 80), subscription_plan: { id: plan } });
  const months = [month(81, "511651880837840896", "521847234246082599"), month(82, "511651880837840896", "521847234246082599"), month(83, "511651871736201216", "521846918637420545"),
    { ...month(84, "511651880837840896", "521847234246082599"), source_type: 14, gifter_user_id: U.taro.id }];
  const stored = { id: sf(NOW - DAY, 85), sku_id: "1333912750274904064", type: 9, consumed: false };
  const active = { id: sf(NOW - DAY, 86), sku_id: "1333912750274904064", type: 11, consumed: false, starts_at: iso(NOW - DAY), ends_at: iso(NOW + 2 * DAY) };
  return [...(credit === "months" || credit === "only" || credit === "all" ? months : []), ...(credit === "hours" || credit === "all" ? [stored] : []), ...(credit === "active" || credit === "all" ? [active] : [])];
}

export const mockCreditPays = () => credit === "months" || credit === "only" || credit === "all";
export const mockPromotion = () => active;

export const giftPromotionRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/billing\/nitro-affinity$/, handler: () => ok(Object.values(U).slice(0, 3)) },
  {
    method: "GET", pattern: /^\/promotions$/,
    handler: (req) => ok(q1(req, "platform") === "0" && q1(req, "locale") ? [...(available ? [active] : []), ...(nitroCards ? [nitroMarketing()] : []), ...(mode === "rewards" ? [rewardMarketing(giftRewards)] : [])] : []),
  },
  {
    method: "GET", pattern: /^\/users\/@me\/applications\/521842831262875670\/entitlements$/,
    matches: (req) => q1(req, "exclude_consumed") === "false",
    handler: () => ok([]),
  },
  {
    method: "GET", pattern: /^\/users\/@me\/applications\/521842831262875670\/entitlements$/,
    matches: (req) => q1(req, "exclude_consumed") === "true",
    handler: () => ok(credits()),
  },
  {
    method: "GET", pattern: /^\/users\/@me\/outbound-promotions\/codes$/,
    handler: (_req, state) => {
      const claimed = claims.get(state);
      if (mode === "claimed") return ok([
        { user_id: ME.id, promotion: active, code: "MOCK-ARCADE", claimed_at: iso(NOW) },
        { user_id: ME.id, promotion: ended, code: "MOCK-SOUNDWAVE", claimed_at: iso(NOW - 7 * DAY) },
      ]);
      return ok(claimed ? [{ user_id: ME.id, promotion: active, code: "MOCK-ARCADE", claimed_at: claimed }] : []);
    },
  },
  {
    method: "POST", pattern: /^\/outbound-promotions\/(\d+)\/claim$/,
    handler: (req, state) => {
      if (!available || req.params[0] !== active.id) return notFound("promotion");
      if (mode === "promo-failed" || ME.premium_type !== 2) return fail(403, 50001, "Unavailable promotion");
      if (claims.has(state) || mode === "claimed") return fail(409, 0, "Already claimed");
      const claimed = iso(Date.now());
      claims.set(state, claimed);
      return ok({ user_id: ME.id, promotion: active, code: "MOCK-ARCADE", claimed_at: claimed });
    },
  },
];
