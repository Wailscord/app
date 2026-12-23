import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { giftCardBody, giftCardPin, euroCountries } from "@/views/billing/giftCards";
import { finishGiftClaim } from "../chatGifts";
import { getUserExperimentBucket } from "../experiments";
import { getCurrentUser } from "../user";
import { DiscordAPIError } from "./messages";
import { canApplyShopProduct, COLLECTIBLES_APPLICATION_ID, fetchShopProduct, type ShopProduct } from "./shop";
import type { PrivatePanelSession } from "./privatePanelSession";

const alphabet = "[abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789]";
const printed = (size: number, groups: number) => `(?:${alphabet}{${size}}-?){${groups - 1}}${alphabet}{${size}}`;
const giftPattern = new RegExp(`^(?:WUMP-?)?(${printed(4, 4)}|${printed(4, 6)}|${printed(5, 3)}|[A-Za-z]{4}-?[0-9A-Za-z]{4}-?[A-Za-z]{4})$`);
const giftHost = /^(?:https?:\/\/)?(?:discord\.gift\/|discord(?:app)?\.com\/gifts\/)/i;

export function parseGiftCode(value: string) {
  return giftPattern.exec(value.trim().replace(giftHost, ""))?.[1].replaceAll("-", "");
}

type Source = { default?: boolean; country?: string; billing_address?: { country?: string; postal_code?: string } };
export interface GiftBilling { blocked: boolean; country?: string; postalCode: string; euro: boolean }

export async function giftBilling(session: PrivatePanelSession, store: CurrentUser["store_country"]): Promise<GiftBilling> {
  const sources = await session.request<Source[]>("GET", "/users/@me/billing/payment-sources");
  const source = sources.findLast((s) => s.default) ?? sources[0];
  const address = source?.billing_address;
  const region = store?.set_at != null ? store.country : address?.country || store?.country;
  const country = region && /^[A-Z]{2}$/.test(region) ? region : undefined;
  return { blocked: (source?.country || address?.country) === "RU", country, postalCode: address?.postal_code ?? "", euro: euroCountries.includes(country ?? "") };
}

export interface GiftDetails {
  skuId: string;
  name: string;
  applicationId: string;
  applicationName: string;
  image?: string;
  sender?: string;
  senderId?: string;
  expires: number;
  uses: number;
  maxUses: number;
  flags: number;
  claimed: boolean;
  redeemed: boolean;
  styled: boolean;
  style?: number;
  promotion: boolean;
  branches?: string[];
  plan?: { monthly: boolean; count: number; agreement?: boolean };
  gameItem: boolean;
  product?: ShopProduct;
}

const invalid = () => new DiscordAPIError(404, { code: 10038 });
const canonical = (code: string) => typeof code === "string" && /^[a-zA-Z0-9]{1,128}$/.test(code);
const record = (value: unknown): value is Record<string, unknown> => value != null && typeof value === "object" && !Array.isArray(value);
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();

function assertGiftCode(raw: unknown, code: string): asserts raw is Record<string, unknown> {
  if (!record(raw) || !canonical(code) || raw.code !== code || raw.denied || raw.revoked !== undefined && raw.revoked !== false ||
    raw.promotion != null && (!record(raw.promotion) || !snowflake(raw.promotion.id))) throw invalid();
}

function subscription(raw: Record<string, unknown>, sender?: string): GiftDetails["plan"] {
  const { subscription_plan: plan, subscription_plan_id: id, gift_subscription_agreement: agreement } = raw;
  if (plan == null) {
    if (id != null || agreement != null) throw invalid();
    return;
  }
  if (!record(plan) || !snowflake(plan.id) || id != null && id !== plan.id ||
    plan.sku_id != null && plan.sku_id !== raw.sku_id || plan.interval !== 1 && plan.interval !== 2 ||
    !count(plan.interval_count) || !plan.interval_count) throw invalid();
  let renews: boolean | undefined;
  if (agreement != null) {
    if (!record(agreement) || typeof agreement.renews !== "boolean" || !sender) throw invalid();
    renews = agreement.renews;
  }
  return { monthly: plan.interval === 1, count: plan.interval_count, agreement: renews };
}

export function previewGiftDetails(raw: unknown, code: string): GiftDetails {
  assertGiftCode(raw, code);
  const { store_listing: listing, application, user, uses, max_uses: maxUses, application_id: applicationId } = raw;
  if (!record(listing) || !record(listing.sku)) throw invalid();
  const sku = listing.sku;
  const plain = record(sku.name) ? sku.name.default : sku.name;
  const name = text(plain) && (sku.preorder_release_at != null || sku.preorder_approximate_release_date != null) ? t("evinTd", { name: plain }) : plain;
  const thumbnail = record(listing.thumbnail) ? listing.thumbnail.id : undefined;
  if (!snowflake(sku.id) || sku.id !== raw.sku_id || !text(name) || !snowflake(applicationId) ||
    sku.application_id != null && sku.application_id !== applicationId ||
    sku.type != null && (!count(sku.type) || sku.type < 1 || sku.type > 5 || (sku.type === 5) !== (raw.subscription_plan != null)) ||
    sku.product_line != null && !count(sku.product_line)) throw invalid();

  let applicationName = name;
  if (application != null) {
    if (!record(application) || application.id != null && application.id !== applicationId) throw invalid();
    if (application.name != null) {
      if (!text(application.name)) throw invalid();
      applicationName = application.name;
    }
  }
  let senderId: string | undefined, sender: string | undefined;
  if (user != null) {
    if (!record(user) || !snowflake(user.id)) throw invalid();
    senderId = user.id;
    const display = user.global_name ?? user.username;
    if (display != null) {
      if (!text(display)) throw invalid();
      sender = display;
    }
  }
  const flags = raw.flags ?? 0, style = raw.gift_style ?? undefined, branches = raw.entitlement_branches ?? undefined;
  const expires = raw.expires_at == null ? Infinity : text(raw.expires_at) ? Date.parse(raw.expires_at) : NaN;
  if (!count(uses) || !count(maxUses) || !maxUses || !count(flags) || flags > 7 || Number.isNaN(expires) ||
    raw.redeemed !== undefined && typeof raw.redeemed !== "boolean" || style !== undefined && !count(style) ||
    branches !== undefined && (!Array.isArray(branches) || !branches.every(snowflake))) throw invalid();

  return {
    name, skuId: sku.id, applicationId, applicationName, gameItem: sku.product_line === 14,
    image: snowflake(thumbnail) ? thumbnail : snowflake(sku.thumbnail_asset_id) ? sku.thumbnail_asset_id : undefined,
    sender, senderId, flags, expires, uses, maxUses, claimed: uses >= maxUses, redeemed: raw.redeemed === true,
    styled: style != null, style, promotion: raw.promotion != null, branches, plan: subscription(raw, sender),
  };
}

export type GiftLookup =
  | { kind: "card"; initial: string }
  | { kind: "promotion"; url: string }
  | { kind: "gift"; gift: GiftDetails; accept(): Promise<void> };

export async function resolveInventoryGift(session: PrivatePanelSession, input: string, cards: boolean): Promise<GiftLookup> {
  const text = input.trim(), code = parseGiftCode(text);
  const pin = cards && /^[a-zA-Z0-9\s-]+$/.test(text) ? giftCardPin(text) : "";
  if (pin) {
    try {
      await session.request("POST", "/billing/gift-card/view", { pin });
      return { kind: "card", initial: text };
    } catch (error) {
      if (!(error instanceof DiscordAPIError) || ![400, 404].includes(error.status) || error.code === 590009 || !code) throw error;
    }
  }
  if (!code) throw invalid();
  return resolveGift(session, code, null);
}

export async function resolveLinkedGift(session: PrivatePanelSession, code: string): Promise<GiftLookup> {
  if (!canonical(code)) throw invalid();
  return resolveGift(session, code, null);
}

export async function resolveChatGift(session: PrivatePanelSession, code: string, channelId: string): Promise<GiftLookup> {
  if (!canonical(code) || !snowflake(channelId)) throw invalid();
  return resolveGift(session, code, channelId);
}

const blockPurchases = murmurhash3("2026-03-block-purchases");
class GiftRestriction extends Error {}

export function giftClaimError(gift: GiftDetails, user: CurrentUser | undefined = getCurrentUser()): Error | undefined {
  if (gift.redeemed) return new DiscordAPIError(400, { code: 50051 });
  if (gift.claimed) return new DiscordAPIError(400, { code: 50050 });
  if (Date.now() >= gift.expires) return invalid();
  if (user?.verified !== true) return new DiscordAPIError(400, { code: 40002 });
  if (getUserExperimentBucket(blockPurchases) === 1) return new GiftRestriction(t("fev8MQ"));
  if ((gift.flags & 4 || gift.plan?.agreement != null) && (!gift.senderId || gift.senderId === user.id)) {
    return new DiscordAPIError(400, { code: 50054 });
  }
  if (gift.flags & 2 && ((user.premium_type ?? 0) > 0 || user.premium)) return new DiscordAPIError(400, { code: 100023 });
  if (gift.flags & 1) return new GiftRestriction(t("iA5vA1"));
}

const redeeming = new Set<string>();

async function resolveGift(session: PrivatePanelSession, code: string, channelId: string | null): Promise<GiftLookup> {
  const path = `/entitlements/gift-codes/${code}`;
  async function resolve() {
    session.assertCurrent();
    const raw = await session.request<unknown>("GET", path, undefined, {
      with_application: ["false"], with_subscription_plan: ["true"], with_gift_subscription_agreement: ["true"],
    });
    session.assertCurrent();
    if (!record(raw)) throw invalid();
    return raw;
  }
  let raw = await resolve();
  if (raw.promotion != null) {
    assertGiftCode(raw, code);
    return { kind: "promotion", url: `https://discord.com/billing/promotions/${code}` };
  }
  let gift = previewGiftDetails(raw, code);
  if (gift.plan && raw.gift_subscription_agreement === undefined) {
    const fresh = await resolve();
    const updated = previewGiftDetails(fresh, code);
    if (updated.promotion || fresh.gift_subscription_agreement === undefined || updated.skuId !== gift.skuId ||
      updated.applicationId !== gift.applicationId || updated.senderId !== gift.senderId ||
      !record(raw.subscription_plan) || !record(fresh.subscription_plan) || raw.subscription_plan.id !== fresh.subscription_plan.id) throw invalid();
    raw = fresh;
    gift = updated;
  }
  if (raw.subscription_trial != null) throw invalid();
  if (gift.applicationId === COLLECTIBLES_APPLICATION_ID) {
    session.assertCurrent();
    gift.product = await fetchShopProduct(gift.skuId);
    session.assertCurrent();
    if (!canApplyShopProduct(gift.product)) throw invalid();
  }
  let sent = false;
  return { kind: "gift", gift, async accept() {
    session.assertCurrent();
    if (sent) throw new DiscordAPIError(400, { code: 50051 });
    const error = giftClaimError(gift);
    if (error) throw error;
    sent = true;
    if (redeeming.has(code)) throw new DiscordAPIError(400, { code: 50051 });
    redeeming.add(code);
    try {
      const receipt = await session.request<unknown>("POST", `${path}/redeem`, { channel_id: channelId, gateway_checkout_context: null });
      session.assertCurrent();
      if (!record(receipt) || receipt.sku_id !== gift.skuId || receipt.application_id != null && receipt.application_id !== gift.applicationId ||
        receipt.user_id != null && receipt.user_id !== session.account || receipt.id != null && !snowflake(receipt.id) ||
        receipt.gift_code != null && receipt.gift_code !== code || receipt.code != null || receipt.deleted || receipt.revoked ||
        receipt.denied || receipt.pending || receipt.success === false) throw new Error("Invalid gift redemption response");
    } catch (reason) {
      session.assertCurrent();
      if (reason instanceof DiscordAPIError && reason.status >= 400 && reason.status < 500) finishGiftClaim(code, reason);
      throw reason;
    } finally {
      redeeming.delete(code);
    }
    finishGiftClaim(code);
  } };
}

export interface WalletCredit { amount: number; currency: string }
export async function redeemInventoryCard(session: PrivatePanelSession, billing: GiftBilling, input: string, postal: string, country: string) {
  if (billing.blocked || !giftCardPin(input) || (billing.euro ? !euroCountries.includes(country) : !postal.trim())) throw invalid();
  return session.request<WalletCredit>("POST", "/billing/gift-card/redeem", giftCardBody(input, postal, country, billing.euro));
}

export function giftRejection(error: unknown) {
  if (error instanceof GiftRestriction) return error.message;
  if (error instanceof DiscordAPIError) {
    if (error.status === 429) return t("GX91jv");
    switch (error.code) {
      case 40002: return t("S+MhPD");
      case 50054: case 100168: return t("wa9h7F");
      case 50050: return t("Iw2TUW");
      case 50051: return t("mdLtb5");
      case 10038: return t("roztIr");
      case 100023: return t("4YTHKw", { planName: t(getCurrentUser()?.premium_type === 2 ? "lG6a5x" : "FSOz78") });
      case 100021: return t("9i1J30");
      case 100024: return t("U26WX+");
      case 50097: return t("ypuSd8");
      case 100060: return t("mXMmWE");
      case 590009: return t("uo9YsP");
      case 590011: return t("aFr+i6");
    }
  }
  return t("s9+XlB");
}
