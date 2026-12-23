import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button, Heading, Spinner, Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { User } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { GiftIcon } from "@/icons";
import { useDataConsents } from "@/stores/actions/consent";
import { COLLECTIBLES_APPLICATION_ID } from "@/stores/actions/shop";
import { requestRecommendations, wishlistSettings } from "@/stores/actions/wishlist";
import { getActivityHistory, subscribeActivityHistory } from "@/stores/activityInventory";
import { getChannel, getDMChannelId } from "@/stores/channel";
import { canReadHistory, canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { useExperimentBucket } from "@/stores/experiments";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useActivities, useStatus } from "@/stores/presence";
import { useRelationshipStore } from "@/stores/relationship";
import { isApplicationInTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { userAvatarURL, userBannerURL } from "@/utils";
import { directFriendCandidate } from "@/views/chat/message/system/friendAcceptedCopy";
import { GameCommerceCheckout } from "@/views/gameProfile/commerce/Checkout";
import type { CommerceConfig } from "@/views/gameProfile/commerce/data";
import { useCommerceStore, useStorefrontConfig } from "@/views/gameProfile/commerce/store";
import { displayActivities } from "@/views/members/activity";
import type { ProfileWidget, ProfileWishlist } from "@/views/profile/contentTypes";
import { canViewWishlist, getProfileContent, useProfileContent } from "@/views/profile/profileContent";
import { WishlistCard } from "@/views/profile/ProfileWishlist";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { useProfileData, type ProfileData } from "@/views/profile/useProfileData";
import { Line } from "@/views/profile/wishlistProducts";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { canStartGift, giftLimit, giftOffer, giftProducts, type GiftOffer, type GiftProduct, type Recommendations } from "./giftWishlistData";
import "@/views/gameProfile/commerce/commerce.css";
import "./giftWishlist.css";

interface Props { recipient: User; onNitro(): void; onClose(): void }

function eligible(id: string) {
  const channel = getChannel(getDMChannelId(id));
  const peer = channel && directFriendCandidate(channel);
  return peer?.id === id && canReadHistory(channel) && canViewWishlist(peer);
}

export function GiftWishlist(props: Props) {
  const { id } = props.recipient;
  const auth = useUserStore((s) => s.authSession);
  const account = useUserStore((s) => s.currentUserId);
  const generation = useLurkingStore((s) => s.connected ? s.generation : null);
  const [session] = useState({ auth, account, generation });
  const streaming = useStreamerMode((s) => s.enabled);
  const blocked = useExperimentBucket("2026-03-block-purchases") === 1;
  const allowed = () => eligible(id);
  useRelationshipStore(allowed);
  useUserSetting(allowed);
  const readable = useAccess(allowed);
  const current = useCallback(() => {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    return user.authSession === session.auth && user.currentUserId === session.account && gateway.connected &&
      gateway.generation === session.generation && !useStreamerMode.getState().enabled && eligible(id);
  }, [session, id]);
  if (!auth || !account || auth !== session.auth || account !== session.account || generation == null || generation !== session.generation ||
    !readable || streaming || blocked) return null;
  return <RecipientProfile key={id} {...props} current={current} />;
}

interface ScopedProps extends Props { current(): boolean }
function RecipientProfile(props: ScopedProps) {
  const id = props.recipient.id;
  const data = useProfileData(id, null);
  const content = useProfileContent(data, "sidebar");
  const locale = useLocale();
  const country = useUserStore((s) => s.countryCode);
  if (!data.user || !data.profile || data.profile.application || content.owner !== id || content.loading || content.failed) return null;
  const resource = getProfileContent(id)?.wishlist;
  let settings;
  try { settings = wishlistSettings(data.profile); } catch { return null; }
  if (settings && (settings.visibility !== 1 || settings.id !== resource?.id || settings.updatedAt !== resource.updatedAt || !resource.value)) return null;
  if (!settings && resource) return null;
  return <Catalog key={`${locale}:${country}`} {...props} recipient={data.user} profile={data} widgets={content.widgets} list={resource?.value} />;
}

interface CatalogProps extends ScopedProps { profile: ProfileData; widgets: ProfileWidget[]; list?: ProfileWishlist }
function Catalog(props: CatalogProps) {
  const config = useStorefrontConfig();
  const generation = useCommerceStore((s) => s.generation);
  const games = useMemo(() => config?.value?.storefronts.filter((entry) => !isApplicationInTestMode(entry.application_id)) ?? [], [config, generation]);
  if (!config || config.state === "loading") return null;
  return <Gifts key={generation} {...props} games={games} />;
}

function useRecentGames(owner: string, games: CommerceConfig["storefronts"], enabled: boolean) {
  const ids = useMemo(() => enabled ? [...new Set(games.flatMap((entry) => entry.game_id ? [entry.game_id, entry.application_id] : [entry.application_id]))] : [], [games, enabled]);
  const subscribe = useCallback((notify: () => void) => {
    const off = ids.map((id) => subscribeActivityHistory(id, notify));
    return () => { for (const unsubscribe of off) unsubscribe(); };
  }, [ids]);
  return useSyncExternalStore(subscribe, () => ids.filter((id) => getActivityHistory(id).friends.some((friend) => friend.id === owner)).join(","));
}

interface GiftProps extends CatalogProps { games: CommerceConfig["storefronts"] }
function useRecommendationScope({ recipient, profile, widgets, games }: GiftProps, count: number) {
  const personalize = useDataConsents((s) => s.values?.personalization === true && !s.saving);
  const enabled = personalize && count < giftLimit;
  const activities = useActivities(recipient.id);
  const status = useStatus(recipient.id);
  const recent = useRecentGames(recipient.id, games, enabled);
  const mutual = useAccess(() => enabled ? profile.profile?.mutual_guilds?.filter(({ id }) => isJoinedGuild(id) && canViewGuildContent(id)).map(({ id }) => id).join(",") : undefined);
  return useMemo(() => {
    if (!enabled) return "";
    const signals = new Set(recent.split(","));
    if (status !== "offline" && status !== "invisible") {
      for (const activity of displayActivities(activities)) if (activity.application_id) signals.add(activity.application_id);
    }
    for (const { data } of widgets) {
      if ("games" in data) for (const game of data.games) signals.add(game.game_id);
      if (data.type === "application") signals.add(data.application_id);
    }
    const guilds = new Set(mutual?.split(","));
    const ids = new Set([COLLECTIBLES_APPLICATION_ID]);
    for (const { application_id, game_id, guild_id } of games) {
      if (signals.has(application_id) || game_id && signals.has(game_id) || guild_id && guilds.has(guild_id)) ids.add(application_id);
    }
    return count || ids.size > 1 ? [...ids].sort().join(",") : "";
  }, [enabled, count, activities, status, recent, mutual, widgets, games]);
}

function Gifts(props: GiftProps) {
  const { list, games, recipient, current } = props;
  const owner = recipient.id;
  const [now, setNow] = useState(Date.now);
  const allowed = useMemo(() => new Set(games.map((entry) => entry.application_id)), [games]);
  const organic = useMemo(() => giftProducts(list, allowed, now), [list, allowed, now]);
  const scope = useRecommendationScope(props, organic.count);
  const [fill, setFill] = useState<{ list?: ProfileWishlist; key: string; data?: Recommendations }>();
  const valid = useCallback(() => current() && getProfileContent(owner)?.wishlist?.value === list, [current, owner, list]);
  const recommendationCurrent = useCallback(() => {
    const consent = useDataConsents.getState();
    return !!consent.values?.personalization && !consent.saving && valid();
  }, [valid]);
  useEffect(() => {
    setFill(undefined);
    if (!scope || !recommendationCurrent()) return;
    const controller = new AbortController();
    const { signal } = controller;
    void requestRecommendations<Record<string, unknown>>(owner, scope.split(","), giftLimit, signal).then((data) => {
      if (signal.aborted || !recommendationCurrent()) return;
      const ok = Array.isArray(data?.skus) && (data.applications == null || Array.isArray(data.applications));
      setFill({ list, key: scope, data: ok ? data : undefined });
    }, () => { if (!signal.aborted && recommendationCurrent()) setFill({ list, key: scope }); });
    return () => controller.abort();
  }, [owner, list, scope, recommendationCurrent]);
  const ready = scope && fill?.key === scope && fill.list === list ? fill : undefined;
  const { products, count, next } = useMemo(() => ready?.data
    ? giftProducts(list, allowed, now, { owner, scope: scope.split(","), data: ready.data }) : organic,
  [ready, list, allowed, now, owner, scope, organic]);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - Date.now(), 0x7fffffff));
    return () => clearTimeout(timer);
  }, [next, now]);
  const reduced = useReducedMotion();
  const loading = !!scope && !ready;
  if (!loading && (!products.length || ready && !ready.data)) return null;
  const { profile, onClose, onNitro } = props;
  const username = profile.name;
  const title = count >= giftLimit ? t("YcL/Vr", { username }) : count ? t("dIDKgi", { username }) : t("BCi1gT");
  const banner = profile.profile?.user_profile?.banner;
  const image = userBannerURL(owner, typeof banner === "string" || banner === null ? banner : recipient.banner, false, 713);
  const { theme } = profile;
  function viewAll() {
    if (!valid()) return;
    onClose();
    openUserProfileModal(owner, undefined, "wishlist");
  }
  return <section className={cx("giftWishlist", theme.className)} aria-label={title} style={theme.style}>
    {image && <img className="giftWishlistBanner" src={image} alt="" />}
    <div className="up-wishHeader">
      <Heading variant="heading-lg/semibold">{title}</Heading>
      {count > giftLimit && <button type="button" className="up-wishAll body-xs/normal wc-focus-ring" onClick={viewAll}>{t("y6PSA3")}</button>}
    </div>
    {loading ? <div className="giftWishlistLoading" role="status" aria-label={t("pfChQr")}><Spinner /></div> : <ul className="up-wishGrid">
      {products.map((item, index) => <li key={item.row.sku_id} data-source={index < count ? "wishlist" : "recommendation"}>
        <WishlistCard product={item} user={recipient} reduced={reduced} now={now} labels={false} isNew={false} pricing={list?.storefront_pricing}
          giftAction={item.row.sku_product_line === Line.nitro
            ? <Button icon={GiftIcon} onClick={() => { if (valid() && item.deadline > Date.now()) onNitro(); }}>{t("QAZA5f")}</Button>
            : <GiftAction item={item} recipient={owner} current={index < count ? valid : recommendationCurrent} />} />
        {index < count && count < products.length && <Tooltip text={t("OnWY3/")}><img className="giftWishlistOwner" alt={t("OnWY3/")} src={userAvatarURL(recipient, false, 20)} /></Tooltip>}
      </li>)}
    </ul>}
  </section>;
}

function GiftAction({ item, recipient, current }: { item: GiftProduct; recipient: string; current(): boolean }) {
  const [review, setReview] = useState<{ item: GiftProduct; offer?: GiftOffer }>();
  const [checkout, setCheckout] = useState(false);
  useEffect(() => {
    if (!current()) return;
    setCheckout(false);
    const controller = new AbortController();
    const { signal } = controller;
    void giftOffer(item, signal).then((offer) => {
      if (!signal.aborted && current()) setReview({ item, offer });
    }, () => { if (!signal.aborted && current()) setReview({ item }); });
    return () => controller.abort();
  }, [item, current]);
  if (review?.item !== item) return <Spinner />;
  const { offer } = review;
  if (!offer) return <Text role="status" variant="body-sm/semibold">{t("RWouSQ")}</Text>;
  return <>
    <Button icon={GiftIcon} onClick={() => {
      if (!current()) return;
      if (canStartGift(item, offer)) setCheckout(true);
      else setReview({ item });
    }}>{t("QAZA5f")}</Button>
    {checkout && <GameCommerceCheckout applicationId={item.applicationId} skuId={item.row.sku_id} gift giftRecipientId={recipient}
      catalog={offer.product ? "collectibles" : undefined} product={offer.product} onClose={() => setCheckout(false)} />}
  </>;
}
