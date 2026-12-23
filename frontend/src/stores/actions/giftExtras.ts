import type { PrivatePanelSession } from "./privatePanelSession";

const retailers = new Map<string, readonly [string, string][]>([
  ["US", [
    ["Walmart", "https://www.walmart.com/ip/Discord-25-Gift-Card-Digital/20844423221?classType=REGULAR&from=/search"],
    ["Best Buy®", "https://www.bestbuy.com/product/discord-25-gift-card-digital/JJG34YFV8K/sku/6685454"],
    ["Target", "https://www.target.com/p/discord-gift-card-email-delivery/-/A-1013530846?preselect=1013327744"],
    ["GameStop", "https://www.gamestop.com/gift-cards/virtual-currency/products/discord-25-gift-card/448794.html"],
  ]],
  ["IT", [["Gamelife", "https://www.gamelife.it/cava0261-discord-25-eur-codice-di-attivazione?attribute_values=4"]]],
  ["ES", [["GAME", "https://www.game.es/codigo-discord-25/269118"]]],
  ["FR", [["Micromania", "https://www.micromania.fr/p/carte-discord-25-euros-166241.html"]]],
]);

export function giftRetailers(bucket: number, country?: string) {
  return bucket === 1 && country ? retailers.get(country) : undefined;
}

type TierKey = string | number;
interface Tier {
  key: TierKey;
  name?: string | null;
  simple_icon_url?: string | null;
  complex_icon_static_url?: string | null;
  requirements: { threshold?: number | null }[];
}
interface Badge {
  badge_id: number;
  current_tier?: TierKey | null;
  next_tier?: TierKey | null;
  progress?: { current: number; threshold?: number | null }[] | null;
  tiers: Tier[];
}

interface GiftTier {
  key: TierKey;
  name: string;
  threshold: number;
  icon?: string;
}

export interface GiftingBadge {
  tiers: GiftTier[];
  current?: GiftTier;
  next?: GiftTier;
  count: number;
  threshold: number;
  remaining: number;
  percent: number;
}

const staticIcon = /^https:\/\/cdn\.discordapp\.com\/(?:badge-icons\/[a-f0-9]{32}|assets\/content\/[a-f0-9]{64}|assets\/[a-f0-9]{16})\.(?:png|webp|svg)$/;

function tierView(tier: Tier): GiftTier {
  const icon = [tier.complex_icon_static_url, tier.simple_icon_url].find((url): url is string => typeof url === "string" && staticIcon.test(url));
  const threshold = tier.requirements[0]?.threshold ?? 0;
  if (!Number.isSafeInteger(threshold) || (tier.name != null && typeof tier.name !== "string")) throw new Error("Invalid gifting tier");
  return { key: tier.key, name: tier.name ?? "", threshold, icon };
}

export async function fetchGiftingBadge(session: PrivatePanelSession): Promise<GiftingBadge | undefined> {
  const badge = await session.request<Badge>("GET", "/users/@me/badges/17");
  session.assertCurrent();
  if (badge?.badge_id !== 17 || !Array.isArray(badge.tiers) || !badge.tiers.length) return;
  const tiers = badge.tiers.map(tierView);
  const current = tiers.find((tier) => tier.key === badge.current_tier);
  const next = tiers.find((tier) => tier.key === badge.next_tier);
  const progress = badge.progress?.[0];
  const count = progress?.current ?? 0;
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(progress?.threshold ?? 0)) return;
  const threshold = (next ?? current)?.threshold ?? 0;
  const remaining = Math.max(0, (progress?.threshold ?? 0) - count);
  const percent = threshold > 0 ? Math.max(0, Math.min(100, count / threshold * 100)) : 100;
  return { tiers, current, next, count, threshold, remaining, percent };
}
