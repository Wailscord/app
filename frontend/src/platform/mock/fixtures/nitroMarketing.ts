import type { MarketingProperties } from "../../../discord/marketingProto";
import { marketingProto } from "../../../discord/proto";
import { DAY, HOUR, NOW, iso, sf } from "../util";

const NITRO_HOME = 2;
const art = "https://cdn.discordapp.com/assets/content/2d617cf5c40353ca4ec6ac76e1a48f6781439c18db06b8cfab0f194358abe555.svg";
const asset = { lightUrl: art, darkUrl: art, lightStaticUrl: art, darkStaticUrl: art };

export function nitroMarketing() {
  const id = sf(NOW - DAY, 90);
  const card = (header: string, nitroHomeSection: number, position: number, buttonAction: number, copy: string): MarketingProperties => ({
    nitroPerkCard: { header, description: "An offline sample card.", foreground: asset, placements: [NITRO_HOME], position, nitroHomeSection, button: { copy, buttonAction } },
  });
  const properties: MarketingProperties[] = [
    { nitroHomeSectionHeader: { header: "Winter perks", subheader: "{days_left, plural, one {# day} other {# days}} left." } },
    card("Winter badge", 2, 1, 11, "See badges"), card("Winter shop", 2, 0, 9, "Visit the Shop"),
    card("New this week", 3, 2, 12, "Edit profile"), card("Member reward", 1, 0, 10, "Send a gift"),
  ];
  return {
    id, promotion_type: 5, start_date: iso(NOW - DAY), end_date: iso(NOW + 6 * DAY),
    marketing_components: properties.map((value, index) => ({ id: sf(NOW - DAY, 91 + index), promotion_id: id, properties: marketingProto(value) })),
  };
}

export function rewardMarketing(reward_sku_ids: string[]) {
  const id = sf(NOW - DAY, 97);
  return { id, promotion_type: 6, start_date: iso(NOW - DAY), end_date: iso(NOW + 5 * DAY), metadata: { gift_promotion: { reward_sku_ids } },
    marketing_components: [{ id: sf(NOW - DAY, 96), promotion_id: id, properties: marketingProto({ giftBanner: { asset } }) }] };
}

export function shopMarketing() {
  const id = sf(NOW - DAY, 98);
  const shopCoachmark = { header: "Winter collection", body: "New decorations for a short time.", asset, badgeCountdownEndsAt: iso(NOW + 5 * HOUR) };
  const properties: MarketingProperties[] = [{ shopCoachmark },
    { shopCollectionBlock: { title: "Winter gifts", art: asset, button: { copy: "Send a gift", buttonAction: 10 } } },
    { shopCollectionBlock: { title: "Everything on sale", art: asset, button: { copy: "Visit the Shop", buttonAction: 9 } } }];
  return { id, promotion_type: 5, start_date: iso(NOW - DAY), end_date: iso(NOW + DAY),
    marketing_components: properties.map((value, index) => ({ id: sf(NOW - DAY, 99 + index), promotion_id: id, properties: marketingProto(value) })) };
}
