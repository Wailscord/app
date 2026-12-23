import { useEffect } from "react";
import { defineStore, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getLocale, t } from "@/i18n";
import { api } from "./actions/messages";
import { COLLECTIBLES_APPLICATION_ID, Kind, type ShopProduct } from "./actions/shop";
import { daysUntil, regularPrice } from "./shopOffers";
import { useCurrentUser } from "./user";

const EARNED = 1, IN_PROGRESS = 2, NOT_ELIGIBLE = 3, CONSUMED = 4, PERCENT = 2, NON_COMMERCE_ORBS_BACK = 2;

interface OfferBlock { label?: string | null; style?: string | null; icon?: string | null; countdown_unit?: string | null }
type OfferPlace = "PDP_PRICING_TAG" | "CHECKOUT_OFFER_NOTICE";
interface OfferCopy { blocks?: Partial<Record<OfferPlace, OfferBlock | null>> | null }
export interface PromotionLabel { label: string; countdown?: string; blue?: boolean; icon?: "TAG" | "NITRO" | "ORBS" }

interface SaleMetadata {
  type: "COLLECTION_SALE"; collection_id: string;
  countdown_style?: string; show_countdown_cta?: boolean; countdown_position?: "LEFT" | "RIGHT"; show_upsell_blocks?: boolean;
}
interface RewardStates<T> { in_progress?: { progress_steps: T[] } | null; earned?: T | null; consumed?: T | null }
interface RewardCopy { title?: string | null; description?: string | null }
interface CollectSurface extends RewardCopy { reward_states?: RewardStates<{ hero_url?: string }> | null }
interface CollectMetadata {
  type: "COLLECT_AND_CLAIM"; collection_id: string; subtype?: "TAKEOVER" | "BASIC";
  shop_home?: CollectSurface | null;
  index_page?: CollectSurface | null;
  shared?: {
    progress_indicator: RewardCopy & {
      indicator_reward_states?: RewardStates<RewardCopy> | null;
      assets: { background_url?: string; reward_preview: { hidden_url?: string | null; revealed_url?: string } };
      style?: { content_theme?: string; progress_color?: string } | null;
    };
    help_center?: { id?: string | null } | null;
  } | null;
}
interface TargetedMetadata {
  type: "TARGETED_OFFER";
  reward?: { collected?: { override_title?: string | null } | null; checkout?: { offer_notice?: { text?: string | null } | null } | null } | null;
}
interface SequencedMetadata { type: "COLLECTION_SEQUENCED_OFFER"; collection_id: string; position: number }

export interface ShopPromotion {
  id: string;
  application_id: string;
  display_name?: string | null;
  reward_status?: number | null;
  reward_config?: { discount?: { id?: string; type: number; amount: number; fiat_enabled?: boolean } | null; action?: { action_type?: number; sku_ids?: string[]; orbs_back_quantity?: number | null } | null } | null;
  sku_ids?: string[] | null;
  applies_to_all_skus?: boolean;
  include_bundles?: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  redemption_ends_at?: string | null;
  progress?: { current: number; target: number } | null;
  tenant_metadata?: { collectibles?: (SaleMetadata | CollectMetadata | TargetedMetadata | SequencedMetadata) & OfferCopy } | null;
}

interface PromotionState extends Versioned { account: string | null; promotion: ShopPromotion | null; fetchedAt: number; loading: boolean }
const useShopPromotions = defineStore<PromotionState>(() => ({ v: 0, account: null, promotion: null, fetchedAt: 0, loading: false }));
let generation = 0;
function clear() {
  generation++;
  useShopPromotions.setState({ account: null, promotion: null, fetchedAt: 0, loading: false });
}
on("READY", clear);
on("LOGOUT", clear);

export async function loadShopPromotions(account: string, force = false) {
  const state = useShopPromotions.getState();
  if (state.account === account && (state.loading || (!force && Date.now() - state.fetchedAt < 60_000))) return;
  const started = ++generation;
  useShopPromotions.setState({ account, loading: true, promotion: state.account === account ? state.promotion : null });
  const promotion = await api<{ promotions: ShopPromotion[] }>("GET", "/storefront/promotions", undefined, {
    application_ids: [COLLECTIBLES_APPLICATION_ID],
  }).then(({ promotions }) => promotions.find((entry) => entry.application_id === COLLECTIBLES_APPLICATION_ID) ?? null).catch(() => null);
  if (started === generation) useShopPromotions.setState({ promotion, fetchedAt: Date.now(), loading: false });
}

export function useShopPromotion() {
  const account = useCurrentUser()?.id;
  const promotion = useShopPromotions((state) => state.account === account ? state.promotion : null);
  useEffect(() => { if (account) void loadShopPromotions(account); }, [account]);
  return promotion;
}

export function promotionActive(promotion: ShopPromotion, now = Date.now()) {
  return (!promotion.starts_at || Date.parse(promotion.starts_at) <= now) && (!promotion.ends_at || Date.parse(promotion.ends_at) > now);
}

export function promotionPercent(promotion: ShopPromotion | null | undefined) {
  const discount = promotion?.reward_config?.discount;
  return discount?.type === PERCENT && discount.fiat_enabled === true ? discount.amount : null;
}

export function offerAction(promotion: ShopPromotion | null, storefrontPricing: boolean) {
  if (!promotion?.reward_config?.discount) return undefined;
  if (storefrontPricing && promotion.tenant_metadata?.collectibles?.type !== "TARGETED_OFFER") return undefined;
  return t(promotionPercent(promotion) === 100 ? "302tKP" : "7EGhnE");
}

function appliesTo(promotion: ShopPromotion, skuId: string) {
  return promotion.applies_to_all_skus === true || !!promotion.sku_ids?.includes(skuId);
}

export function promotionOrbs(promotion: ShopPromotion | null, skuId: string) {
  const action = promotion?.reward_config?.action, amount = action?.orbs_back_quantity ?? 0;
  return promotion && action?.action_type === NON_COMMERCE_ORBS_BACK && amount > 0 && appliesTo(promotion, skuId) ? amount : undefined;
}

export function promotedItems(product: ShopProduct, collectionId: string, collection: { sku_id: string }) {
  if (product.type !== Kind.bundle) return Number(collection.sku_id === collectionId);
  if (collection.sku_id === collectionId) return new Set((product.bundled_products ?? product.items ?? []).map((part) => part.sku_id)).size;
  return 0;
}

export function productPromotion(promotion: ShopPromotion | null, product: ShopProduct, collection?: { sku_id: string }, now = Date.now()) {
  const data = promotion?.tenant_metadata?.collectibles;
  if (!promotion || !data) return null;
  switch (data.type) {
    case "COLLECTION_SALE":
      return promotion.reward_status === EARNED && promotionActive(promotion, now) && promotion.sku_ids?.includes(product.sku_id) ? promotion : null;
    case "COLLECT_AND_CLAIM":
      return promotion.reward_status != null && collection && promotedItems(product, data.collection_id, collection) > 0 ? promotion : null;
    case "TARGETED_OFFER":
      return promotion.reward_status === EARNED && promotion.reward_config?.discount?.fiat_enabled && appliesTo(promotion, product.sku_id) &&
        !product.premium_type && product.is_first_party !== false && (product.type !== Kind.bundle || promotion.include_bundles) &&
        regularPrice(product) ? promotion : null;
    case "COLLECTION_SEQUENCED_OFFER":
      return promotionActive(promotion, now) && appliesTo(promotion, product.sku_id) && (product.type !== Kind.bundle || promotion.include_bundles) ? promotion : null;
    default:
      return null;
  }
}

export function checkoutOffer(promotion: ShopPromotion | null, invoice?: { orbs_reward?: number | null; invoice_items?: { discounts?: { discount_id?: string | null }[] }[] }) {
  const data = promotion?.tenant_metadata?.collectibles;
  if (!promotion || !data) return null;
  if (data.type === "COLLECT_AND_CLAIM") return promotion;
  const id = promotion.reward_config?.discount?.id;
  const reduced = id != null && !!invoice?.invoice_items?.some((item) => item.discounts?.some(({ discount_id }) => discount_id === id));
  return reduced || data.type === "COLLECTION_SEQUENCED_OFFER" && (invoice?.orbs_reward ?? 0) > 0 ? promotion : null;
}

function longDate(value?: string | null) {
  return value ? new Date(value).toLocaleDateString(getLocale(), { month: "long", day: "numeric", year: "numeric" }) : null;
}

function offerLabel(promotion: ShopPromotion, label: string, orbsBack?: number | null) {
  const data = promotion.tenant_metadata?.collectibles;
  const values: Record<string, string | null | undefined> = {
    promotion_end_date: longDate(promotion.ends_at),
    claim_end_date: longDate(promotion.redemption_ends_at),
    promotion_display_name: promotion.display_name,
    position: data?.type === "COLLECTION_SEQUENCED_OFFER" ? String(data.position) : null,
    discount_percent: promotionPercent(promotion)?.toString(),
    orbs_back: orbsBack ? String(orbsBack) : null,
  };
  let complete = true;
  const text = label.replaceAll(/\[([^\]\r\n]+)\]\(\{help_center_url\}\)/g, "$1").replaceAll(/\{(\w*)\}|[{}]/g, (_, name?: string) => {
    const value = name && values[name];
    if (!value) complete = false;
    return value || "";
  });
  return complete ? text : null;
}

export function sequencedLabel(promotion: ShopPromotion | null, place: OfferPlace, orbsBack?: number | null, now = Date.now()): PromotionLabel | null {
  const data = promotion?.tenant_metadata?.collectibles, block = data?.blocks?.[place];
  if (!promotion || data?.type !== "COLLECTION_SEQUENCED_OFFER" || !block?.label) return null;
  if (promotion.reward_status === CONSUMED || promotion.reward_status === NOT_ELIGIBLE) return null;
  if (promotion.reward_config?.action?.action_type !== NON_COMMERCE_ORBS_BACK && promotionPercent(promotion) == null) return null;
  const left = promotion.ends_at ? Date.parse(promotion.ends_at) - now : Infinity;
  const label = left > 0 ? offerLabel(promotion, block.label, orbsBack) : null;
  if (!label) return null;
  const countdown = !Number.isFinite(left) ? undefined : block.countdown_unit === "HOURS" ? t("anAI9+", { hours: Math.ceil(left / 3_600_000) }) :
    block.countdown_unit === "DAYS" ? t("w4GEvw", { days: Math.ceil(left / 86_400_000) }) : undefined;
  return { label, countdown, blue: block.style === "BLUE", icon: block.icon === "NITRO" || block.icon === "ORBS" ? block.icon : "TAG" };
}

export function checkoutNotice(promotion: ShopPromotion | null, gift: boolean, now = Date.now()): string | undefined {
  const data = promotion?.tenant_metadata?.collectibles;
  if (data?.type === "TARGETED_OFFER") return data.reward?.checkout?.offer_notice?.text || undefined;
  if (data?.type !== "COLLECT_AND_CLAIM" || gift || promotion?.reward_status !== IN_PROGRESS || !promotion.progress || !promotion.ends_at) return;
  const { current, target } = promotion.progress, numDays = daysUntil(Date.parse(promotion.ends_at), now);
  return numDays > 0 ? t("/nFLZv", { current, target, numDays }) : undefined;
}

export function collectedCopy(promotion: ShopPromotion | null, product: ShopProduct, collection: { sku_id: string } | undefined, more: boolean): { title?: string; text?: string } {
  const data = promotion?.tenant_metadata?.collectibles, name = product.name;
  switch (data?.type) {
    case "TARGETED_OFFER": return { title: data.reward?.collected?.override_title || undefined };
    case "COLLECTION_SALE": {
      const percent = promotionPercent(promotion);
      return percent == null ? {} : { title: t("VuV3Td", { discountOfferAmount: percent }) };
    }
    case "COLLECTION_SEQUENCED_OFFER":
      return { title: t("LoVrW5", { day: data.position }), text: more ? t("st59ZX", { collectibleTitle: name }) : undefined };
    case "COLLECT_AND_CLAIM": {
      const { progress, reward_status } = promotion ?? {};
      if (!progress || !collection) return {};
      const collected = Math.min(progress.current + promotedItems(product, data.collection_id, collection), progress.target), running = reward_status === IN_PROGRESS;
      return { title: running ? t("Jkxtln", { current: collected, target: progress.target }) : undefined,
        text: t(running && collected >= progress.target ? "OUIULI" : "8yvdPi", { collectibleTitle: name }) };
    }
    default: return {};
  }
}

export async function laterOffer(promotion: ShopPromotion | null, signal?: AbortSignal): Promise<boolean> {
  const data = promotion?.tenant_metadata?.collectibles;
  if (data?.type !== "COLLECTION_SEQUENCED_OFFER") return false;
  const offers = await api<{ collection_id?: string; promotions?: { position: number }[] } | null>("GET", "/collectibles-collection-sequenced-offers", undefined, undefined, undefined, signal);
  return offers?.collection_id === data.collection_id && !!offers.promotions?.some(({ position }) => position > data.position);
}

export function promotionTag(promotion: ShopPromotion | null, now = Date.now(), purchased = false): PromotionLabel | null {
  const data = promotion?.tenant_metadata?.collectibles;
  if (!promotion || !data) return null;
  if (data.type === "COLLECTION_SEQUENCED_OFFER") return purchased ? null : sequencedLabel(promotion, "PDP_PRICING_TAG", undefined, now);
  const days = promotion.ends_at ? daysUntil(Date.parse(promotion.ends_at), now) : 0;
  const countdown = days > 0 ? t("w4GEvw", { days }) : undefined;
  if (data.type === "COLLECTION_SALE") {
    const percentage = promotionPercent(promotion);
    if (percentage == null || promotion.display_name == null) return null;
    return { label: t("nebE6s", { promotionName: promotion.display_name, percentage }), countdown };
  }
  if (data.type !== "COLLECT_AND_CLAIM" || promotion.reward_status !== IN_PROGRESS || !promotion.progress) return null;
  return { label: t("8XhAe3", { current: promotion.progress.current, target: promotion.progress.target }), countdown };
}

export type CollectOffer = ShopPromotion & { data: CollectMetadata };

export function collectOffer(promotion: ShopPromotion | null, collectionId: string | undefined): CollectOffer | null {
  const data = promotion?.tenant_metadata?.collectibles;
  if (!promotion || data?.type !== "COLLECT_AND_CLAIM" || promotion.reward_status == null || data.collection_id !== collectionId) return null;
  return { ...promotion, data };
}

function rewardState<T>(states: RewardStates<T> | null | undefined, status: number | null | undefined, current: number): T | undefined {
  if (status === EARNED) return states?.earned ?? undefined;
  if (status === CONSUMED) return states?.consumed ?? undefined;
  const steps = states?.in_progress?.progress_steps;
  if (status !== IN_PROGRESS || !steps?.length) return;
  return steps[Math.min(Math.max(current, 0), steps.length - 1)];
}

function promotionCopy(copy: string, { ends_at, redemption_ends_at, data }: CollectOffer) {
  const article = data.shared?.help_center?.id;
  const values: Record<string, string | null> = { promotion_end_date: longDate(ends_at), claim_end_date: longDate(redemption_ends_at),
    help_center_url: article ? `https://support.discord.com/hc/articles/${article}` : "" };
  return (article ? copy : copy.replaceAll(/\[([^\]\r\n]+)\]\(\{help_center_url\}\)/g, "$1"))
    .replaceAll(/\{(promotion_end_date|claim_end_date|help_center_url|promotion_display_name|position|discount_percent|orbs_back)\}/g, (_, name: string) => values[name] ?? "");
}

export function collectHero(offer: CollectOffer, surface: "home" | "collection") {
  const page = surface === "home" ? offer.data.shop_home : offer.data.index_page;
  return {
    title: page?.title ? promotionCopy(page.title, offer) : undefined,
    summary: page?.description ? promotionCopy(page.description, offer) : undefined,
    banner: offer.data.subtype === "TAKEOVER" && rewardState(page?.reward_states, offer.reward_status, offer.progress?.current ?? 0)?.hero_url || undefined,
  };
}

export interface CollectCardData {
  state: "collecting" | "earned" | "consumed";
  title: string;
  description?: string;
  art?: string;
  background?: string;
  theme: "light" | "dark";
  color?: string;
  ring?: { current: number; target: number };
  progressText?: string;
  timeLeft?: string;
  article?: string;
  reward?: string;
}

export function collectCard(offer: CollectOffer, now = Date.now()): CollectCardData | null {
  const shared = offer.data.shared, status = offer.reward_status;
  if (!shared || status !== IN_PROGRESS && status !== EARNED && status !== CONSUMED) return null;
  const { progress_indicator: indicator, help_center: help } = shared;
  const { hidden_url: hidden, revealed_url: revealed } = indicator.assets.reward_preview;
  const progress = offer.progress ?? (status === IN_PROGRESS ? undefined : { current: 4, target: 4 });
  if (status !== CONSUMED && !progress) return null;
  const copy = rewardState(indicator.indicator_reward_states, status, progress?.current ?? 0);
  const description = copy?.description ?? indicator.description;
  const deadline = status === CONSUMED ? undefined : status === EARNED ? offer.redemption_ends_at ?? offer.ends_at : offer.ends_at;
  const days = deadline ? daysUntil(Date.parse(deadline), now) : 0;
  return {
    state: status === EARNED ? "earned" : status === CONSUMED ? "consumed" : "collecting",
    art: status === CONSUMED ? revealed : hidden ?? revealed,
    background: indicator.assets.background_url,
    theme: indicator.style?.content_theme === "light" ? "light" : "dark",
    color: indicator.style?.progress_color ?? undefined,
    ring: status === CONSUMED ? undefined : progress,
    title: promotionCopy(copy?.title ?? indicator.title ?? "", offer),
    description: description ? promotionCopy(description, offer) : undefined,
    progressText: progress && t("lyXyiY", { current: progress.current, target: progress.target }),
    timeLeft: days > 0 ? t("w4GEvw", { days }) : undefined,
    article: help?.id || undefined,
    reward: offer.reward_config?.action?.sku_ids?.[0],
  };
}

export async function claimShopReward(promotionId: string): Promise<void> {
  await api("POST", `/storefront/promotions/${promotionId}/claim`, {});
  const { account } = useShopPromotions.getState();
  if (account) await loadShopPromotions(account, true);
}

export function collectingItems(promotion: ShopPromotion | null, product: ShopProduct, collection: { sku_id: string }) {
  const data = promotion?.tenant_metadata?.collectibles;
  if (data?.type !== "COLLECT_AND_CLAIM" || promotion?.reward_status !== IN_PROGRESS) return null;
  return promotedItems(product, data.collection_id, collection);
}

export function collectionSale(promotion: ShopPromotion | null, collectionId: string | undefined, now = Date.now()) {
  const data = promotion?.tenant_metadata?.collectibles;
  const percent = promotionPercent(promotion);
  if (!promotion?.ends_at || data?.type !== "COLLECTION_SALE" || data.collection_id !== collectionId || !percent || percent <= 0 || !promotionActive(promotion, now)) return null;
  return { percent, endsAt: Date.parse(promotion.ends_at), style: data.countdown_style ?? "DARK", cta: data.show_countdown_cta ?? true,
    left: data.countdown_position === "LEFT" };
}
