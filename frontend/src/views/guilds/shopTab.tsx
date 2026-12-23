import { useEffect, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { Button, DiscoveryCoachmark, NewBadge, TextBadge } from "@/components/common";
import { t } from "@/i18n";
import type { MarketingAsset } from "@/discord/marketingProto";
import { proxied, type ShopMarketing } from "@/platform/native";
import { navigate } from "@/router";
import {
  DiscoveryContent, SHOP_ENTRY_COACHMARK, SHOP_ENTRY_MARKETING, SHOP_TAB_TOOLTIP, dismissDiscoveryContent, dismissDiscoveryObject, dismissVersion,
  isDiscoveryObjectDismissed, useDiscoveryContent, useVersionDismissed,
} from "@/stores/discovery";
import { useShopTip } from "@/stores/marketing";
import { useStartupFacts } from "@/stores/startupFacts";
import { useUserSettingsStore } from "@/stores/userSettings";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { EnlargeArt, isVideoArt } from "./EnlargeArt";
import type { TabTip } from "./SidebarTab";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const SHOP_BUTTON = "0";
const Kind = { badge: 1, coachmark: 3, tooltip: 4 } as const;
const WISHLIST_ART = "https://cdn.discordapp.com/assets/content/7b1be3836f40d812d78670cd3421cc245cae219ac7d93f5e50c4a80399bd9ef0.svg";

interface News { title: string; body?: string; image?: string; button?: string; badge?: string; ends?: number; kind: number; dismiss(): Promise<unknown>; close(): Promise<unknown> }

let tick = Date.now();
const eachMinute = (listener: () => void) => {
  const timer = setInterval(() => { tick = Date.now(); listener(); }, MINUTE);
  return () => clearInterval(timer);
};

export function shopCountdown(ends: number, now: number): string | undefined {
  const left = ends - now;
  if (!(left > 0)) return;
  return left >= DAY ? t("xF3JRh", { days: Math.floor(left / DAY) }) : left >= HOUR ? t("qojQSe", { hours: Math.floor(left / HOUR) }) : t("JXC6bv");
}

function ShopBadge({ text, ends }: { text?: string; ends?: number }) {
  const now = useSyncExternalStore(eachMinute, () => tick);
  const label = ends && shopCountdown(ends, Math.max(now, Date.now())) || text;
  return label ? <TextBadge expressive>{label}</TextBadge> : <NewBadge expressive />;
}

const time = (value: string | null | undefined) => value ? Date.parse(value) || undefined : undefined;
const themed = (dark: boolean, asset?: MarketingAsset) => dark ? asset?.darkUrl || asset?.lightUrl : asset?.lightUrl || asset?.darkUrl;

function fromMarketing(entry: ShopMarketing, dark: boolean): News {
  const seen = () => dismissVersion(SHOP_ENTRY_MARKETING, entry.version);
  return { title: entry.title ?? "", body: entry.body, image: entry.asset ?? (dark ? entry.asset_dark : entry.asset_light), button: entry.button_label,
    badge: entry.badge_text, ends: time(entry.badge_countdown_ends_at), kind: entry.type, dismiss: seen, close: () => dismissVersion(SHOP_ENTRY_COACHMARK, entry.version) };
}

function useShopNews(): News | undefined {
  const dark = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") !== "light";
  const tip = useShopTip(), marketing = useStartupFacts((state) => state.shopMarketing)?.marketings?.[SHOP_BUTTON];
  const seen = useVersionDismissed(SHOP_ENTRY_MARKETING, marketing?.version ?? 0), closed = useVersionDismissed(SHOP_ENTRY_COACHMARK, marketing?.version ?? 0);
  useUserSettingsStore((state) => state.v);
  if (tip && !isDiscoveryObjectDismissed(SHOP_TAB_TOOLTIP, tip.promotionId)) {
    const { header = "", body, asset, buttonLabel, badgeText, badgeCountdownEndsAt, coachmark } = tip.surface;
    const dismiss = () => dismissDiscoveryObject(SHOP_TAB_TOOLTIP, tip.promotionId);
    return { title: header, body, image: themed(dark, asset), button: buttonLabel, badge: badgeText, ends: time(badgeCountdownEndsAt),
      kind: coachmark ? Kind.coachmark : Kind.tooltip, dismiss, close: dismiss };
  }
  if (!marketing || seen || ![Kind.badge, Kind.coachmark, Kind.tooltip].some((kind) => kind === marketing.type)) return;
  const news = fromMarketing(marketing, dark);
  return closed && news.kind === Kind.coachmark ? { ...news, kind: Kind.badge } : news;
}

const quiet = (work: Promise<unknown>) => void work.catch(() => undefined);
const picture = (url: string | undefined) => url && <img src={proxied(url)} alt="" />;

export function useShopTab(selected: boolean, target: RefObject<HTMLElement | null>): { badge?: ReactNode; tip?: TabTip; coachmark?: ReactNode; visit(): void } {
  const news = useShopNews();
  const wishlist = useDiscoveryContent(DiscoveryContent.WISHLIST_SHOP_BUTTON_POPOVER, !news && !selected);
  const visit = () => {
    if (news) quiet(news.dismiss());
    if (wishlist) quiet(dismissDiscoveryContent(DiscoveryContent.WISHLIST_SHOP_BUTTON_POPOVER));
  };
  useEffect(() => { if (selected) visit(); }, [selected, news?.title, news?.kind]);
  const open = () => { visit(); navigate("/shop"); };
  if (selected) return { visit };
  if (!news) {
    return { visit, coachmark: <DiscoveryCoachmark target={target} shown={wishlist} gradient="blue" title={t("epBu6F")} body={t("o8+3AX")} graphic={picture(WISHLIST_ART)}
      onClose={visit} actions={<Button onClick={open}>{t("dp9qDi")}</Button>} /> };
  }
  const badge = <ShopBadge text={news.badge} ends={news.ends} />;
  if (news.kind === Kind.badge) return { visit, badge };
  if (news.kind === Kind.tooltip) return { visit, badge, tip: { title: news.title, body: news.body, graphic: picture(news.image) } };
  return { visit, badge, coachmark: <DiscoveryCoachmark target={target} shown title={news.title} body={news.body} graphic={news.image && isVideoArt(news.image) ? <EnlargeArt src={news.image} name={news.title} /> : picture(news.image)} graphicSize="lg"
    onClose={() => quiet(news.close())} actions={<Button onClick={open}>{news.button || t("fYfGgK")}</Button>} /> };
}
