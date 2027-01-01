import { useEffect, useState, type ReactNode } from "react";
import { Button, NewBadge, Popout, Spinner, Text, Tooltip, cx } from "@/components/common";
import type { User } from "@/discord/types";
import { LinkExternalSmallIcon, GameControllerIcon, GiftIcon, ShopIcon, TicketIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useCurrentUser, useUser } from "@/stores";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { applicationIconURL } from "@/utils";
import { storeAssetURL, userAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { showStatusError } from "@/views/guilds/AccountStatus";
import { useActivityGame } from "@/views/profile/activity/ActivityMenu";
import { CallStats, useCallStats } from "./CallStats";
import { billingMoney } from "@/views/billing/data";
import type { CommerceSKU, Storefront } from "./data";
import { fetchGiftRecommendations, useGameStorefront, useStorefrontConfig } from "./store";
import { DealBadge, GiftPromotion } from "./GiftPromotion";
import { ProductDialog } from "./index";
import { CardPrice, cardPrices, type ProductSelection } from "./ProductCard";
import "@/views/profile/profileWishlist.css";
import "./callGift.css";

const failedArt = "https://cdn.discordapp.com/assets/content/ca0857da281051f734229e1994112aaa95b21d6f7fce7a1e509357d94c58a949.png";
const badge = DiscoveryContent.VC_GIFTING_STREAM_HEADER_NEW_BADGE;

function useCallGame(userId: string) {
  const shops = useStorefrontConfig()?.value?.storefronts;
  const game = usePresenceStore(() => getActivities(userId).find((activity) => activity.type === 0 && activity.application_id)?.application_id);
  const shop = game ? shops?.findLast((entry) => entry.application_id === game || entry.game_id === game)?.application_id : undefined;
  return { game, shop };
}

function useIcon(applicationId: string | undefined) {
  const icon = useApplications(() => applicationId ? getApplication(applicationId)?.icon : undefined);
  useEffect(() => { if (applicationId) void loadApplication(applicationId).catch(() => undefined); }, [applicationId]);
  return applicationId && icon ? applicationIconURL(applicationId, icon, 20) : undefined;
}

interface ItemProps {
  storefront: Storefront;
  sku: CommerceSKU;
  user: User;
  own: boolean;
  wished: boolean;
  select(selection: ProductSelection): void;
}

const Wished = ({ user }: { user: User }) => <Tooltip text={t("OnWY3/")} delay={350}><span className="callGiftWished"><img src={userAvatarURL(user, false, 48)} alt="" /></span></Tooltip>;

function art(sku: CommerceSKU, width: number) {
  const social = sku.tenant_metadata?.social_layer;
  return {
    image: storeAssetURL(sku.application_id, social?.card_image_asset_id ?? sku.thumbnail_asset_id, width),
    background: storeAssetURL(sku.application_id, social?.card_background_image_asset_id, width),
  };
}

function FeaturedItem({ storefront, sku, user, own, wished, select }: ItemProps) {
  const prices = cardPrices(storefront, sku, !own), { price } = prices;
  const { image, background } = art(sku, 512);
  const text = price && billingMoney(price.amount, price.currency);
  const label = own ? price?.amount === 0 ? t("Oxqca4") : text ? t("Xp5WTn", { price: text }) : t("boqtTA") : text ? tx("o2WeeD", { price: text }) : t("QAZA5f");
  const icon = storeAssetURL(sku.application_id, sku.tenant_metadata?.social_layer?.carousel_items?.[0]?.label_icon_asset_id);
  return <div className="gameCard gameCardActive callGiftFeatured" data-short={!price || undefined}>
    <button type="button" className="gameCardOpen wc-focus-ring" aria-label={sku.name} aria-haspopup="dialog" onClick={() => select({ skuId: sku.id })} />
    <div className="gameCardArt">
      {background && <img className="gameCardBackground" src={background} alt="" draggable={false} />}
      {image ? <img className="gameCardImage" src={image} alt="" draggable={false} />
        : <span className="gameCardTicket"><TicketIcon size="custom" width={80} height={80} color="white" /></span>}
      <span className="gameCardShade" />
    </div>
    {wished && <Wished user={user} />}
    <div className="gameCardDetails">
      <div className="gameCardTitle">{icon && <img src={icon} alt="" width={20} height={20} />}
        <Text variant="body-md/medium" color="text-overlay-light" lineClamp={1}>{sku.name}</Text></div>
      <div className="gameCardDescription"><CardPrice sku={sku} prices={{ ...prices, offer: undefined }} /></div>
    </div>
    <div className="gameCardActions"><Button fullWidth onClick={() => select({ skuId: sku.id, action: own ? "purchase" : "gift" })}>{label}</Button></div>
  </div>;
}

function SmallItem({ sku, user, own, wished, select }: ItemProps) {
  const { image, background } = art(sku, 256);
  return <div className="callGiftItem up-wishCardWrap">
    <Tooltip text={sku.name} labelChild={false}><button type="button" className="up-wishCard wc-focus-ring" aria-label={t("ZBB4Ty", { productName: sku.name })} aria-haspopup="dialog" onClick={() => select({ skuId: sku.id })}>
      <span className="up-wishArt" aria-hidden>{background && <img className="up-wishBackground" src={background} alt="" />}
        {image ? <img className="up-wishGame" src={image} alt="" /> : <Text tag="span" className="up-wishName" variant="body-xs/semibold" lineClamp={3}>{sku.name}</Text>}</span>
    </button></Tooltip>
    {wished && <Wished user={user} />}
    <Button className="callGiftAction" size="small" fullWidth icon={own ? undefined : GiftIcon} onClick={() => select({ skuId: sku.id, action: own ? undefined : "gift" })}>{t(own ? "99GFiS" : "3wFtNJ")}</Button>
  </div>;
}

function useGiftItems(applicationId: string, userId: string, count = 8) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof fetchGiftRecommendations>>>();
  useEffect(() => {
    let mounted = true;
    setItems(undefined);
    void loadApplication(applicationId).catch(() => {});
    fetchGiftRecommendations(applicationId, userId, count).then((value) => { if (mounted) setItems(value); }, () => { if (mounted) setItems([]); });
    return () => { mounted = false; };
  }, [applicationId, userId, count]);
  return items;
}

type GiftItem = Awaited<ReturnType<typeof fetchGiftRecommendations>>[number];
const mixedSources = (items?: GiftItem[]) => !!items?.some(({ wished }) => wished) && items.some(({ wished }) => !wished);

export function ActivityGifts({ userId, gameId }: { userId: string; gameId: string }) {
  const shops = useStorefrontConfig()?.value?.storefronts;
  const shop = shops?.findLast((entry) => entry.application_id === gameId || entry.game_id === gameId)?.application_id;
  return shop ? <GiftRow userId={userId} applicationId={shop} /> : null;
}

function GiftRow({ userId, applicationId }: { userId: string; applicationId: string }) {
  const user = useUser(userId), own = useCurrentUser()?.id === userId;
  const { resource } = useGameStorefront(applicationId), storefront = resource?.value;
  const items = useGiftItems(applicationId, userId, 2);
  const [selection, select] = useState<ProductSelection>();
  const mixed = mixedSources(items), ready = items && storefront;
  if (!user || items && (!items.length || !storefront && resource?.error)) return null;
  return <div className="callGiftRow">
    <div><Text variant="body-xs/medium" color="text-muted">{t(items?.length && items.every(({ wished }) => wished) ? "7lZ31J" : "BCi1gT")}</Text>
      <DealBadge storefront={storefront} /></div>
    {ready ? <div className="callGiftRowItems">{items.map(({ sku, wished }) => <SmallItem key={sku.id} storefront={storefront} sku={sku} user={user} own={own}
      wished={mixed && wished} select={select} />)}</div> : <div className="callGiftRowLoading"><Spinner /></div>}
    {selection && storefront && <ProductDialog storefront={storefront} selection={selection} select={select} giftRecipientId={own ? undefined : userId} />}
  </div>;
}

function GiftItems({ userId, applicationId, featured, close }: { userId: string; applicationId: string; featured?: boolean; close(): void }) {
  const user = useUser(userId), own = useCurrentUser()?.id === userId;
  const storefront = useGameStorefront(applicationId).resource?.value;
  const application = useApplications(() => getApplication(applicationId)), icon = useIcon(applicationId);
  const items = useGiftItems(applicationId, userId);
  const [selection, select] = useState<ProductSelection>();
  const mixed = !own && mixedSources(items);
  const row = (entry: { sku: CommerceSKU; wished: boolean }) => storefront && user && { storefront, user, own, select, sku: entry.sku, wished: mixed && entry.wished };
  const lead = featured ? items?.[0] : undefined, first = lead && row(lead);
  const rest = featured ? items?.slice(1, 7) : items;
  return <>
    <div className="callGiftHead">
      {featured && application && <div className="callGiftApp">{icon && <img src={icon} alt="" />}<Text variant="body-sm/normal">{application.name}</Text></div>}
      <div><Text tag="h2" variant="body-md/normal">{own ? t("kv4lSp") : t("YwV901", { username: user ? displayName(user) : userId })}</Text>
        <Text variant="body-sm/medium" color="text-subtle">{t(own ? "vzZoSF" : "SSgrne")}</Text></div>
    </div>
    <GiftPromotion storefront={storefront} />
    {!items || !storefront ? <div className="callGiftState"><Spinner /></div> : !items.length ? <div className="callGiftState" role="status">
      <img src={proxied(failedArt)} alt="" /><Text variant="body-lg/normal" color="text-subtle">{t("rTU7/z")}</Text></div> : <>
      {first && <FeaturedItem {...first} />}
      {!!rest?.length && <div className="callGiftItems">{rest.map((entry) => { const props = row(entry); return props && <SmallItem key={entry.sku.id} {...props} />; })}</div>}
    </>}
    {application && <Button fullWidth variant="secondary" icon={LinkExternalSmallIcon} iconPosition="end" onClick={() => { close(); navigate(`/shop?tab=game-shops&applicationId=${applicationId}`); }}>
      {t("HDT/rg", { applicationName: application.name })}</Button>}
    {selection && storefront && <ProductDialog storefront={storefront} selection={selection} select={select} giftRecipientId={own ? undefined : userId} />}
  </>;
}

function Panel({ label, featured, children }: { label: string; featured?: boolean; children: ReactNode }) {
  return <div className={cx("callGiftPanel theme-dark scroller-thin", featured && "is-featured")} role="dialog" aria-label={label} onClick={(event) => event.stopPropagation()}>{children}</div>;
}

export function TileGift({ userId }: { userId: string }) {
  const { shop } = useCallGame(userId);
  const own = useCurrentUser()?.id === userId, label = t("wg/30i");
  const [open, setOpen] = useState(false);
  if (!shop || own) return null;
  return <Popout position="left" align="bottom" spacing={8} animation="fade" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <Panel featured label={label}><GiftItems featured userId={userId} applicationId={shop} close={closePopout} /></Panel>}>
    <div className="tileGift" data-open={open}><Tooltip text={label} labelChild={false}><Button size="small" variant="overlay-secondary" icon={GiftIcon} aria-label={label} /></Tooltip></div>
  </Popout>;
}

export function TileGame({ userId }: { userId: string }) {
  const { game } = useCallGame(userId);
  const open = useActivityGame(game), icon = useIcon(game);
  const name = useApplications(() => game ? getApplication(game)?.name : undefined);
  if (!open || !icon) return null;
  return <Tooltip text={t("ajHoOr")} labelChild={false}><button type="button" className="tileGame body-sm/medium wc-focus-ring" aria-label={t("ajHoOr")} onClick={open}>
    <img src={icon} alt="" /><span className="tileName">{name}</span></button></Tooltip>;
}

function GameProfileButton({ game }: { game: string }) {
  const open = useActivityGame(game), icon = useIcon(game);
  return open && <button type="button" className="callGiftButton wc-focus-ring" onClick={open}>
    {icon ? <img src={icon} alt="" /> : <GameControllerIcon size="xs" aria-hidden />}{t("f7aVGn")}</button>;
}

export function StreamGame({ userId }: { userId: string }) {
  const { game, shop } = useCallGame(userId);
  return game ? <StreamGameButton key={`${userId}:${game}`} userId={userId} game={game} shop={shop} /> : null;
}

function StreamGameButton({ userId, game, shop }: { userId: string; game: string; shop?: string }) {
  const user = useUser(userId), own = useCurrentUser()?.id === userId;
  const applicationId = shop ?? game;
  const stats = useCallStats(userId, applicationId);
  const icon = useIcon(applicationId);
  const openGame = useActivityGame(game);
  const fresh = useDiscoveryContent(badge, !stats.loading && (stats.shown || !!shop));
  if (stats.loading || !user) return null;
  if (!stats.shown && !shop) return <GameProfileButton game={game} />;
  const Icon = stats.shown ? GameControllerIcon : own ? ShopIcon : GiftIcon;
  const image = stats.shown ? stats.rankIcon ?? icon : undefined;
  const label = stats.shown ? stats.rank ?? t("9njbm2") : t(own ? "e6S76Q" : "8ZzYIv");
  return <Popout position="bottom" align="center" animation="fade" renderPopout={({ closePopout }) => <Panel featured={!stats.shown} label={stats.shown && !shop ? t("EKR8Ps") : label}>
    {stats.shown && <CallStats user={user} applicationId={applicationId} stats={stats} close={closePopout} />}
    {shop ? <GiftItems featured={!stats.shown} userId={userId} applicationId={shop} close={closePopout} /> :
      openGame && <Button fullWidth onClick={() => { closePopout(); openGame(); }}>{t("ajHoOr")}</Button>}
  </Panel>}>
    <button type="button" className="callGiftButton wc-focus-ring" onClick={() => { if (fresh) void dismissDiscoveryContent(badge).catch(showStatusError); }}>
      {image ? <img src={image} alt="" /> : <Icon size="xs" aria-hidden />}{label}{fresh && <NewBadge />}</button>
  </Popout>;
}
