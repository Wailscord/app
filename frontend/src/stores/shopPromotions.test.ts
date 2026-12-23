import { expect, test, vi } from "vitest";
import type { ShopProduct } from "./actions/shop";
import { checkoutNotice, checkoutOffer, claimShopReward, collectCard, collectedCopy, collectHero, collectOffer, laterOffer, promotionTag, sequencedLabel, type ShopPromotion } from "./shopPromotions";

const api = vi.hoisted(() => vi.fn());
vi.mock("./actions/messages", async (original) => ({ ...await original<object>(), api }));

const now = Date.now(), DAY = 86_400_000;
const product = { sku_id: "7", name: "Comet", type: 0 } as ShopProduct;
const collection = { sku_id: "70" };
function promotion(tenant: NonNullable<ShopPromotion["tenant_metadata"]>["collectibles"], more: Partial<ShopPromotion> = {}): ShopPromotion {
  return { id: "1", application_id: "2", reward_status: 1, ends_at: new Date(now + 3 * DAY).toISOString(), reward_config: { discount: { id: "9", type: 2, amount: 25, fiat_enabled: true } },
    tenant_metadata: { collectibles: tenant }, ...more };
}
const sale = promotion({ type: "COLLECTION_SALE", collection_id: "70" });
const collecting = (current: number, reward_status = 2) => promotion({ type: "COLLECT_AND_CLAIM", collection_id: "70" }, { reward_status, progress: { current, target: 3 } });
const discounted = { invoice_items: [{ discounts: [{ discount_id: "9" }] }] };

test("a sale counts only when its discount is on the invoice", () => {
  expect(checkoutOffer(sale, discounted)).toBe(sale);
  expect(checkoutOffer(sale, { invoice_items: [{ discounts: [{ discount_id: "8" }] }] })).toBeNull();
  expect(checkoutOffer(sale)).toBeNull();
  const orbs = promotion({ type: "COLLECTION_SEQUENCED_OFFER", collection_id: "70", position: 2 }, { reward_config: null });
  expect(checkoutOffer(orbs, { orbs_reward: 50 })).toBe(orbs);
  expect(checkoutOffer(orbs, { orbs_reward: 0 })).toBeNull();
});

test("the checkout explains a collection in progress, but not for a gift or after it ends", () => {
  const running = collecting(1);
  expect(checkoutNotice(running, false, now)).toContain("3");
  expect(checkoutNotice(running, true, now)).toBeUndefined();
  expect(checkoutNotice(running, false, now + 4 * DAY)).toBeUndefined();
  expect(checkoutNotice(promotion({ type: "TARGETED_OFFER", reward: { checkout: { offer_notice: { text: "For you" } } } }), false)).toBe("For you");
});

test("the receipt counts this item towards the collection", () => {
  const first = collectedCopy(collecting(1), product, collection, false), last = collectedCopy(collecting(2), product, collection, false);
  expect(first.title).toMatch(/2.*3/);
  expect(last.title).toMatch(/3.*3/);
  expect(last.text).not.toBe(first.text);
  expect(collectedCopy(collecting(3, 1), product, collection, false).title).toBeUndefined();
  expect(collectedCopy(sale, product, collection, false).title).toContain("25");
});

test("only a later day of the same collection promises another offer", async () => {
  const day = promotion({ type: "COLLECTION_SEQUENCED_OFFER", collection_id: "70", position: 2 });
  api.mockResolvedValue({ collection_id: "70", promotions: [{ position: 1 }, { position: 2 }] });
  expect(await laterOffer(day)).toBe(false);
  api.mockResolvedValue({ collection_id: "70", promotions: [{ position: 3 }] });
  expect(await laterOffer(day)).toBe(true);
  api.mockResolvedValue({ collection_id: "71", promotions: [{ position: 3 }] });
  expect(await laterOffer(day)).toBe(false);
});

test("a dated offer fills in its label, or hides it when a value is missing or the offer is spent", () => {
  const offer = (label: string, more: Partial<ShopPromotion> = {}) => promotion({ type: "COLLECTION_SEQUENCED_OFFER", collection_id: "70", position: 2,
    blocks: { PDP_PRICING_TAG: { label, countdown_unit: "HOURS", style: "BLUE" }, CHECKOUT_OFFER_NOTICE: { label: "{orbs_back} Orbs back" } } }, more);
  expect(promotionTag(offer("Day {position}: {discount_percent}% off [rules]({help_center_url})"), now)).toMatchObject({ label: "Day 2: 25% off rules", blue: true, countdown: expect.stringContaining("72") });
  expect(promotionTag(offer("{promotion_display_name}"), now)).toBeNull();
  expect(promotionTag(offer("{surprise}"), now)).toBeNull();
  expect(promotionTag(offer("Day {position}", { reward_status: 4 }), now)).toBeNull();
  expect(promotionTag(offer("Day {position}"), now, true)).toBeNull();
  expect(promotionTag(offer("Day {position}"), now + 4 * DAY)).toBeNull();
  expect(sequencedLabel(offer(""), "CHECKOUT_OFFER_NOTICE", 500, now)?.label).toBe("500 Orbs back");
  expect(sequencedLabel(offer(""), "CHECKOUT_OFFER_NOTICE", 0, now)).toBeNull();
});

const reward = (more: Partial<ShopPromotion>, subtype: "TAKEOVER" | "BASIC" = "TAKEOVER") => promotion({ type: "COLLECT_AND_CLAIM", collection_id: "70", subtype,
  shop_home: { title: "Comet week", reward_states: { in_progress: { progress_steps: [{ hero_url: "zero" }, { hero_url: "one" }] }, earned: { hero_url: "won" } } },
  shared: { progress_indicator: { title: "Collect them", indicator_reward_states: { earned: { title: "Claim it" }, consumed: { title: "Yours" } },
    assets: { reward_preview: { hidden_url: "hidden", revealed_url: "shown" } } } } }, more);

test("a reward belongs to its own collection and to people who take part", () => {
  expect(collectOffer(reward({ reward_status: 2 }), "70")).not.toBeNull();
  expect(collectOffer(reward({ reward_status: 2 }), "71")).toBeNull();
  expect(collectOffer(reward({ reward_status: undefined }), "70")).toBeNull();
  expect(collectOffer(sale, "70")).toBeNull();
});

test("only an earned reward can be claimed, and its art stays hidden until then", () => {
  const card = (more: Partial<ShopPromotion>) => {
    const offer = collectOffer(reward(more), "70");
    return offer && collectCard(offer, now);
  };
  expect(card({ reward_status: 2, progress: { current: 1, target: 3 } })).toMatchObject({ state: "collecting", title: "Collect them", art: "hidden", ring: { current: 1, target: 3 } });
  expect(card({ reward_status: 1 })).toMatchObject({ state: "earned", title: "Claim it", art: "hidden" });
  expect(card({ reward_status: 4 })).toMatchObject({ state: "consumed", title: "Yours", art: "shown", ring: undefined });
  expect(card({ reward_status: 3 })).toBeNull();
  expect(card({ reward_status: 2, progress: undefined })).toBeNull();
});

test("the takeover art follows the progress, a basic offer keeps the usual hero", () => {
  const banner = (more: Partial<ShopPromotion>, subtype?: "BASIC") => {
    const offer = collectOffer(reward(more, subtype), "70");
    return offer && collectHero(offer, "home").banner;
  };
  expect(banner({ reward_status: 2, progress: { current: 0, target: 3 } })).toBe("zero");
  expect(banner({ reward_status: 2, progress: { current: 3, target: 3 } })).toBe("one");
  expect(banner({ reward_status: 1 })).toBe("won");
  expect(banner({ reward_status: 2, progress: { current: 0, target: 3 } }, "BASIC")).toBeUndefined();
});

test("claiming names the promotion", async () => {
  api.mockReset().mockResolvedValue({});
  await claimShopReward("42");
  expect(api).toHaveBeenCalledWith("POST", "/storefront/promotions/42/claim", {});
});
