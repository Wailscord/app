import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import type { GiftCustomizationBanner, MarketingGiftIcon, MarketingPerkCard, MarketingSectionHeader, ShopCollectionBlock, ShopTabCopy } from "@/discord/marketingProto";
import { decodeMarketingProto } from "@/discord/proto";
import { getLocale } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { on } from "./dispatcher";
import { useStartupFacts } from "./startupFacts";
import { getCurrentUserId, useCurrentUser } from "./user";

const HOUR = 3600_000, DAY = 24 * HOUR;
const MARKETING_MOMENT = 5, GIFT_PROMOTION = 6;
const NITRO_HOME = 2;
const Section = { banner: 2, whatsNew: 3 } as const;

interface ServerComponent { id: string; promotion_id: string; properties: string; start_date?: string | null; end_date?: string | null }
export interface MarketingPromotion {
  id: string; promotion_type: number; trial_id?: string | null; start_date: string; end_date: string; priority?: number;
  marketing_components?: ServerComponent[] | null;
  metadata?: { gift_promotion?: { reward_sku_ids?: string[] } | null; premium_promotion?: { reward_config?: { bogo?: { enabled?: boolean } | null } | null } | null } | null;
}
interface GiftPromotion { rewards: string[]; end: number; banner?: GiftCustomizationBanner }

interface Component<T> {
  id: string; promotionId: string; surface: T; timed: boolean; start: number; end: number; promotionEnd: number; priority: number;
}
export type PerkCardComponent = Component<MarketingPerkCard>;
export type ShopBlockComponent = Component<ShopCollectionBlock>;
export interface ShopTip extends ShopTabCopy { coachmark: boolean }
interface Surfaces { cards: PerkCardComponent[]; headers: Component<MarketingSectionHeader>[]; giftIcons: Component<MarketingGiftIcon>[]; shopTips: Component<ShopTip>[]; shopBlocks: ShopBlockComponent[]; gift?: GiftPromotion; extraMonth?: number }
interface State extends Surfaces { status: "idle" | "loading" | "ready" }

const empty: State = { status: "idle", cards: [], headers: [], giftIcons: [], shopTips: [], shopBlocks: [] };
export const useMarketingStore = create<State>(() => empty);
let revision = 0;
on(["READY", "LOGOUT"], () => { revision++; useMarketingStore.setState(empty, true); });

const time = (value: string | null | undefined, fallback: number) => {
  const parsed = value == null ? NaN : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

function readProperties(encoded: Parameters<typeof decodeMarketingProto>[0]) {
  try { return decodeMarketingProto(encoded); } catch { return undefined; }
}

export function readMarketing(promotions: readonly MarketingPromotion[]): Surfaces {
  const cards: PerkCardComponent[] = [], headers: Component<MarketingSectionHeader>[] = [], giftIcons: Component<MarketingGiftIcon>[] = [];
  const shopTips: Component<ShopTip>[] = [], shopBlocks: ShopBlockComponent[] = [];
  let gift: GiftPromotion | undefined, extraMonth: number | undefined;
  for (const promotion of promotions) {
    if (promotion.promotion_type === GIFT_PROMOTION && !gift) {
      const rewards = promotion.metadata?.gift_promotion?.reward_sku_ids?.filter(snowflake) ?? [];
      if (rewards.length) gift = { rewards, end: time(promotion.end_date, Infinity) };
    }
    if (promotion.promotion_type === MARKETING_MOMENT && promotion.metadata?.premium_promotion?.reward_config?.bogo?.enabled) extraMonth = time(promotion.end_date, Infinity);
    if (!promotion.marketing_components || promotion.promotion_type === MARKETING_MOMENT && promotion.trial_id != null) continue;
    const start = time(promotion.start_date, -Infinity), promotionEnd = time(promotion.end_date, Infinity);
    for (const row of promotion.marketing_components) {
      if (!snowflake(row.id)) continue;
      const properties = readProperties(row.properties);
      if (!properties) continue;
      const component = { id: row.id, promotionId: row.promotion_id, timed: row.start_date != null || row.end_date != null,
        start: time(row.start_date, start), end: time(row.end_date, promotionEnd), promotionEnd, priority: promotion.priority ?? 101 };
      const { nitroPerkCard, nitroHomeSectionHeader, shopGiftIcon, shopCoachmark, shopTabTooltip, shopCollectionBlock, giftBanner } = properties;
      if (giftBanner && gift && promotion.promotion_type === GIFT_PROMOTION) gift.banner = giftBanner;
      if (shopCollectionBlock) shopBlocks.push({ ...component, surface: shopCollectionBlock });
      if (nitroPerkCard) cards.push({ ...component, surface: nitroPerkCard });
      if (nitroHomeSectionHeader) headers.push({ ...component, surface: nitroHomeSectionHeader });
      if (shopGiftIcon) giftIcons.push({ ...component, surface: shopGiftIcon });
      const tip = shopCoachmark ?? shopTabTooltip;
      if (tip) shopTips.push({ ...component, surface: { ...tip, coachmark: tip === shopCoachmark } });
    }
  }
  return { cards, headers, giftIcons, shopTips, shopBlocks, gift, extraMonth };
}

async function loadMarketing() {
  if (useMarketingStore.getState().status !== "idle" || !getCurrentUserId()) return;
  const current = revision;
  useMarketingStore.setState({ status: "loading" });
  const promotions = useStartupFacts.getState().promotions ??
    await api<MarketingPromotion[]>("GET", "/promotions", undefined, { locale: [getLocale()], platform: ["0"] }).catch(() => []);
  let result: Surfaces;
  try {
    result = readMarketing(promotions);
  } catch (error) {
    console.error("[marketing] reading promotions failed", error);
    result = empty;
  }
  if (current === revision) useMarketingStore.setState({ ...result, status: "ready" });
}

function active(component: Component<unknown>, userId: string, now: number) {
  if (now < component.start || now > component.end || now >= component.promotionEnd) return false;
  if (!component.timed || component.start === -Infinity) return true;
  return murmurhash3(`${component.promotionId}:${userId}`) % 10_000 < 10_000 * Math.min(1, (now - component.start) / HOUR * 0.2);
}

const descending = (a: number, b: number) => a === b ? 0 : a > b ? -1 : 1;
function byPriority(a: Component<unknown>, b: Component<unknown>) {
  return a.priority - b.priority || descending(a.start, b.start) || -descending(a.end, b.end) || (BigInt(a.id) < BigInt(b.id) ? 1 : -1);
}

export function placeCards<T, C>(base: readonly T[], cards: readonly PerkCardComponent[], render: (card: PerkCardComponent) => C): (T | C)[] {
  const out: (T | C)[] = [...base];
  const positioned = cards.filter((card) => card.surface.position).sort((a, b) => (a.surface.position ?? 0) - (b.surface.position ?? 0));
  let last = -1;
  for (const card of positioned) {
    last = Math.min(Math.max((card.surface.position ?? 0) - 1, last + 1), out.length);
    out.splice(last, 0, render(card));
  }
  for (const card of cards) if (!card.surface.position) out.push(render(card));
  return out;
}

export function nitroHomeCards({ cards, headers }: Pick<State, "cards" | "headers">, userId: string, now = Date.now()) {
  const header = headers.filter((component) => active(component, userId, now)).sort(byPriority)[0];
  const banner: PerkCardComponent[] = [], whatsNew: PerkCardComponent[] = [], rewards: PerkCardComponent[] = [];
  for (const card of cards) {
    const { header: title, placements, nitroHomeSection } = card.surface;
    if (!title?.trim() || !placements?.includes(NITRO_HOME) || !active(card, userId, now)) continue;
    (nitroHomeSection === Section.whatsNew ? whatsNew : nitroHomeSection === Section.banner && header ? banner : rewards).push(card);
  }
  return { header, banner: placeCards([], banner, (card) => card), whatsNew, rewards };
}

function useMarketing(load = true) {
  const userId = useCurrentUser()?.id ?? "";
  const state = useMarketingStore();
  const [now, setNow] = useState(Date.now);
  useEffect(() => { if (load) void loadMarketing(); }, [userId, load]);
  useEffect(() => {
    const next = Math.min(...[...state.cards, ...state.headers, ...state.giftIcons, ...state.shopTips, ...state.shopBlocks].flatMap(({ end, promotionEnd }) => [end + 1, promotionEnd]).concat(state.gift?.end ?? []).filter((end) => end > now));
    if (next - now >= DAY) return;
    const timer = setTimeout(() => setNow(Date.now()), next - now);
    return () => clearTimeout(timer);
  }, [state, now]);
  return { state, userId, now };
}

export function useNitroHomeCards() {
  const { state, userId, now } = useMarketing();
  return useMemo(() => nitroHomeCards(state, userId, now), [state, userId, now]);
}

export function useGiftIconAnimation() {
  const { state, userId, now } = useMarketing();
  return state.giftIcons.filter((component) => active(component, userId, now)).sort(byPriority)[0]?.surface.trinketAnimation;
}

export function useGiftPromotion() {
  const { state, now } = useMarketing();
  return state.gift && state.gift.end > now ? state.gift : undefined;
}

export function useExtraMonth() {
  const { state, now } = useMarketing();
  return !!state.extraMonth && state.extraMonth >= now;
}

export function useShopCollectionBlocks() {
  const { state, userId, now } = useMarketing();
  return state.shopBlocks.filter((component) => active(component, userId, now)).sort(byPriority);
}

export function useShopTip() {
  const { state, userId, now } = useMarketing(useStartupFacts((facts) => facts.promotions != null));
  return state.shopTips.filter((component) => active(component, userId, now))
    .sort((a, b) => Number(b.surface.coachmark) - Number(a.surface.coachmark) || byPriority(a, b))[0];
}

type CopyValues = Readonly<Record<string, string | number>>;

export function countdownValues({ promotionEnd }: Component<unknown>): CopyValues {
  if (!Number.isFinite(promotionEnd)) return {};
  const end = new Date(promotionEnd), now = new Date();
  return {
    days_left: Math.max(0, Math.ceil((promotionEnd - now.getTime()) / DAY)),
    promotion_end_date: end.toLocaleDateString(getLocale(), {
      month: "long", day: "numeric", year: end.getFullYear() === now.getFullYear() ? undefined : "numeric",
    }),
  };
}

export function formatCopy(copy: string | undefined, values: CopyValues): string {
  let failed = false;
  const lookup = (name: string) => {
    if (!Object.hasOwn(values, name)) failed = true;
    return values[name];
  };
  const text = (copy ?? "")
    .replaceAll(/\{\s*(\w+)\s*,\s*plural\s*,((?:\s*(?:=\d+|\w+)\s*\{[^{}]*\})+)\s*\}/g, (_, name: string, body: string) => {
      const count = Number(lookup(name));
      const options = new Map(Array.from(body.matchAll(/(=\d+|\w+)\s*\{([^{}]*)\}/g), ([, key, option]) => [key, option]));
      const option = options.get(`=${count}`) ?? options.get(new Intl.PluralRules(getLocale()).select(count)) ?? options.get("other");
      if (option === undefined) failed = true;
      return (option ?? "").replaceAll("#", count.toLocaleString(getLocale()));
    })
    .replaceAll(/\{\s*(\w+)\s*\}/g, (_, name: string) => String(lookup(name)));
  return failed || /[{}]/.test(text) ? "" : text.trim();
}
