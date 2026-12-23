import { promotionActive, type CommerceSKU, type Storefront, type StorefrontPricing, type StorefrontPromotion } from "./data";

const SELF = 0, ORB_REDEMPTION = 1, EARNED = 1;
export interface OrbOffer {
  amount: number;
  earned: boolean;
  promotion?: StorefrontPromotion;
  expires: number;
}

export function gameOrbOffer(storefront: Storefront, sku: CommerceSKU, pricing: StorefrontPricing | undefined, now = Date.now()): OrbOffer | undefined {
  if (sku.application_id !== storefront.application_id || !pricing) return;
  const assignment = pricing.sku_price_map[sku.id];
  if (!assignment?.offer_result_ids || !pricing.offer_result_id_map) return;
  const price = pricing.pricing_result_id_map[assignment.pricing_result_id]?.[SELF]?.user_price.find((entry) => entry.currency === "discord_orb");
  if (!price) return;
  for (const id of assignment.offer_result_ids) {
    const result = pricing.offer_result_id_map[id];
    if (!result || result.type !== ORB_REDEMPTION || !result.purchase_types.includes(SELF)) continue;
    const promotion = storefront.promotions?.[result.promotion_id];
    if (promotion && (promotion.id !== result.promotion_id || !promotionActive(promotion, now))) return;
    return { amount: price.amount, earned: result.reward_status === EARNED, promotion,
      expires: promotion?.ends_at ? Date.parse(promotion.ends_at) : Infinity };
  }
}

export function orbGate(offer: OrbOffer | undefined, balance: number | null) {
  if (!offer) return "hidden";
  if (!offer.earned) return "needsNitro";
  return balance == null || balance < offer.amount ? "earn" : "redeem";
}
