import type { CurrentUser } from "@/discord/types";
import { squadRole } from "./billing";
import { safeURL } from "@/utils/externalURL";
import { hasBoostDiscount, ownedBoostSubscription, type BoostSubscription } from "@/views/guildSpace/boosts/policy";
import type { PrivatePanelSession } from "./privatePanelSession";

const otherSurfaces = ["logitech", "youtube", "best_buy", "call_of_duty"];
const allowedTrials: Record<string, true> = {
  "520373071933079552": true, "1073698058383917056": true, "902329034132684800": true, "983601860436819968": true,
  "983601860436819969": true, "984244797441048577": true, "1004850445463584768": true,
  "1149009610275815424": true, "1268347360493174784": true,
};

type Subscription = BoostSubscription & { trial_id?: string | null; trial_ends_at?: string | null };

export interface Promotion {
  id: string;
  promotion_type: number;
  flags?: number;
  partner_id?: string | null;
  start_date: string;
  end_date: string;
  outbound_title?: string;
  outbound_terms_and_conditions?: string;
  outbound_redemption_modal_body?: string;
  outbound_redemption_end_date?: string | null;
  outbound_redemption_url_format?: string;
  outbound_redemption_page_link?: string;
  country_list_mode?: "allowlist" | "blocklist";
  allowed_countries?: string[];
  outbound_restricted_countries?: string[];
}

interface Claim {
  user_id: string;
  code: string;
  promotion: Promotion;
}

export interface GiftPromotion {
  id: string;
  title: string;
  terms: string;
  body: string;
  claimUntil: number;
  redeemUntil: number;
  urlFormat: string;
  pageLink: string;
  code?: string;
}

export interface GiftPromotionInventory {
  rows: GiftPromotion[];
  eligible: boolean | null;
}

export type PromotionTier = "free" | "other" | "member" | "fractional" | "nitro";

export function promotionTier(user: CurrentUser): PromotionTier {
  if (!user.premium_type) return "free";
  if (user.premium_type !== 2) return "other";
  if (squadRole(user) === "member") return "member";
  const state = user.premium_state as { premium_source?: number } | undefined;
  return state?.premium_source === 2 ? "fractional" : "nitro";
}

export type RewardAccess = "claim" | "blocked" | "upsell";

export async function rewardAccess(session: PrivatePanelSession, tier: PromotionTier): Promise<RewardAccess> {
  if (tier === "free" || tier === "other") return "upsell";
  const subscriptions = await session.request<Subscription[]>("GET", "/users/@me/billing/subscriptions");
  session.assertCurrent();
  const sub = ownedBoostSubscription(subscriptions, session.account);
  if (!sub) return tier === "member" ? "claim" : "upsell";
  if (!hasBoostDiscount(sub.items)) return "upsell";
  if (![1, 2, 3, 9].includes(sub.status) && !(sub.status === 8 && tier === "fractional")) return "upsell";
  const paid = sub.trial_id == null || Object.hasOwn(allowedTrials, sub.trial_id) || sub.trial_ends_at != null && Date.parse(sub.trial_ends_at) <= Date.now();
  return paid ? "claim" : "blocked";
}

function availableIn(promotion: Promotion, country: string | null) {
  if (promotion.country_list_mode === "allowlist") return !!country && promotion.allowed_countries?.includes(country);
  const blocked = promotion.outbound_restricted_countries;
  return !blocked?.length || !!country && !blocked.includes(country);
}

function card(promo: Promotion, code?: string): GiftPromotion | undefined {
  if (!promo || typeof promo.id !== "string" || !/^\d{1,20}$/.test(promo.id) ||
    otherSurfaces.includes(promo.partner_id ?? "") || promo.promotion_type === 7 ||
    typeof promo.outbound_title !== "string" || !promo.outbound_title.trim()) return;
  const end = new Date(promo.end_date);
  const claimUntil = end.getTime();
  const redeemUntil = promo.outbound_redemption_end_date == null ? end.setDate(end.getDate() + 30) : Date.parse(promo.outbound_redemption_end_date);
  if (!Number.isFinite(claimUntil) || !Number.isFinite(redeemUntil)) return;
  return {
    id: promo.id, title: promo.outbound_title, code, claimUntil, redeemUntil,
    terms: typeof promo.outbound_terms_and_conditions === "string" ? promo.outbound_terms_and_conditions : "",
    body: typeof promo.outbound_redemption_modal_body === "string" ? promo.outbound_redemption_modal_body : "",
    urlFormat: typeof promo.outbound_redemption_url_format === "string" ? promo.outbound_redemption_url_format : "",
    pageLink: typeof promo.outbound_redemption_page_link === "string" ? promo.outbound_redemption_page_link : "",
  };
}

function ownedCode(claim: Claim, account: string) {
  return claim?.user_id === account && typeof claim.code === "string" && claim.code.trim() && !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(claim.code)
    ? claim.code : undefined;
}

async function activePromotions(session: PrivatePanelSession, locale: string, country: string | null) {
  const promotions = await session.request<Promotion[]>("GET", "/promotions", undefined, { locale: [locale], platform: ["0"] });
  session.assertCurrent();
  return unconsumed(session, promotions, country);
}

async function unconsumed(session: PrivatePanelSession, promotions: readonly Promotion[], country: string | null) {
  const now = Date.now();
  const active = promotions.filter((promo) => promo?.promotion_type === 4 && Date.parse(promo.start_date) <= now &&
    Date.parse(promo.end_date) > now && availableIn(promo, country));
  if (!active.length) return active;
  const entitlements = await session.request<{ consumed: boolean; promotion_id?: string }[]>("GET",
    "/users/@me/applications/521842831262875670/entitlements", undefined, { exclude_consumed: ["false"] });
  session.assertCurrent();
  const consumed = entitlements.find((entry) => entry.consumed === true && entry.promotion_id != null);
  return consumed ? active.filter((promo) => promo.id !== consumed.promotion_id) : active;
}

const SUPPRESS_NOTIFICATION = 128;
export async function pendingPromotion(session: PrivatePanelSession, promotions: readonly Promotion[], country: string | null, lastSeen: string) {
  const known = BigInt(/^\d+$/.test(lastSeen) ? lastSeen : 0);
  const fresh = promotions.filter(({ id, flags, partner_id }) => /^\d{1,20}$/.test(id) && BigInt(id) > known && !((flags ?? 0) & SUPPRESS_NOTIFICATION) &&
    !otherSurfaces.includes(partner_id ?? ""));
  const active = await unconsumed(session, fresh, country);
  return active.sort((a, b) => Date.parse(a.start_date) - Date.parse(b.start_date))[0]?.id;
}

export async function fetchGiftPromotions(session: PrivatePanelSession, locale: string, tier: PromotionTier, country: string | null): Promise<GiftPromotionInventory> {
  const [claims, active] = await Promise.all([
    session.request<Claim[]>("GET", "/users/@me/outbound-promotions/codes", undefined, { locale: [locale] }),
    tier === "other" ? [] : activePromotions(session, locale, country).catch(() => []),
  ]);
  session.assertCurrent();
  const ended = new Map<string, GiftPromotion>();
  for (const claim of claims) {
    const code = ownedCode(claim, session.account);
    if (!code) continue;
    const row = card(claim.promotion, code);
    if (row) ended.set(row.id, row);
  }
  const current = new Map<string, GiftPromotion>();
  for (const promo of active) {
    if (current.has(promo.id)) continue;
    const row = card(promo, ended.get(promo.id)?.code);
    if (!row) continue;
    ended.delete(row.id);
    current.set(row.id, row);
  }
  const rows = [...ended.values(), ...current.values()];
  const eligible = rows.length ? await rewardAccess(session, tier).then((access) => access === "claim", () => null) : null;
  session.assertCurrent();
  return { rows, eligible };
}

export async function claimGiftPromotion(session: PrivatePanelSession, inventory: GiftPromotionInventory, row: GiftPromotion) {
  session.assertCurrent();
  if (!inventory.eligible || !inventory.rows.includes(row) || row.code != null || row.claimUntil <= Date.now()) {
    throw new Error("Unavailable promotion");
  }
  const claim = await session.request<Claim>("POST", `/outbound-promotions/${row.id}/claim`);
  session.assertCurrent();
  const code = ownedCode(claim, session.account);
  if (!code || claim.promotion?.id !== row.id) throw new Error("Invalid promotion claim");
  return code;
}

export function promotionRedemptionURL(row: GiftPromotion): URL | null {
  const { code } = row;
  if (!code || Date.now() >= row.redeemUntil) return null;
  const source = row.urlFormat || row.pageLink;
  if (!/^https:\/\/[a-z\d.-]+(?:[/?#]|$)/i.test(source) || /[\s\\]/.test(source)) return null;
  const template = row.urlFormat ? source.replace("{code}", () => encodeURIComponent(code)) : source;
  if (/[{}]/.test(template)) return null;
  const url = safeURL(template);
  if (!url || url.username || url.password || !/\.[a-z][a-z\d-]+$/i.test(url.hostname)) return null;
  return url;
}
