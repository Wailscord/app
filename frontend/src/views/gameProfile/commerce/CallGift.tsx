import { useEffect, useState, type ReactNode } from "react";
import { Button, NewBadge, Popout, Spinner, Text, Tooltip } from "@/components/common";
import { LinkExternalSmallIcon, GameControllerIcon, GiftIcon, ShopIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { navigate } from "@/router";
import { useCurrentUser, useUser } from "@/stores";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getActivities, usePresenceStore } from "@/stores/presence";
import { applicationIconURL } from "@/utils";
import { displayName } from "@/utils/names";
import { showStatusError } from "@/views/guilds/AccountStatus";
import { useActivityGame } from "@/views/profile/activity/ActivityMenu";
import { CallStats, useCallStats } from "./CallStats";
import { billingMoney } from "@/views/billing/data";
import { storefrontPrice, type CommerceSKU, type Price } from "./data";
import { fetchGameRecommendations, productPricing, useGameStorefront, useStorefrontConfig } from "./store";
import { ProductCard, ProductDialog, type ProductSelection } from "./index";
import "./callGift.css";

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

function buyText(price: Price | undefined, own: boolean) {
  if (!own) return price ? tx("o2WeeD", { price: billingMoney(price.amount, price.currency) }) : t("QAZA5f");
  if (!price) return t("boqtTA");
  return price.amount ? t("Xp5WTn", { price: billingMoney(price.amount, price.currency) }) : t("Oxqca4");
}

function GiftItems({ userId, applicationId, close }: { userId: string; applicationId: string; close(): void }) {
  const user = useUser(userId), own = useCurrentUser()?.id === userId;
  const storefront = useGameStorefront(applicationId).resource?.value;
  const applicationName = useApplications(() => getApplication(applicationId)?.name);
  const [items, setItems] = useState<CommerceSKU[]>();
  const [failed, setFailed] = useState(false);
  const [selection, select] = useState<ProductSelection>();
  useEffect(() => {
    let mounted = true;
    void loadApplication(applicationId).catch(() => {});
    fetchGameRecommendations(applicationId, userId, 8).then((value) => { if (mounted) setItems(value); }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [applicationId, userId]);
  return <>
    <div><Text>{own ? t("kv4lSp") : t("YwV901", { username: user ? displayName(user) : userId })}</Text>
      <Text variant="body-sm/medium" color="text-subtle">{t(own ? "vzZoSF" : "SSgrne")}</Text></div>
    {failed || items?.length === 0 ? <Text role="status" color="text-subtle">{t("rTU7/z")}</Text> : !items || !storefront ? <Spinner /> :
      <div className="callGiftItems scroller-thin">{items.map((sku) => <div key={sku.id}><ProductCard storefront={storefront} skuId={sku.id} onOpen={(skuId) => select({ skuId })} />
        <Button fullWidth onClick={() => select({ skuId: sku.id, action: own ? "purchase" : "gift" })}>{buyText(storefrontPrice(productPricing(storefront, sku.id), sku, !own), own)}</Button></div>)}</div>}
    {applicationName && <Button fullWidth variant="secondary" icon={LinkExternalSmallIcon} iconPosition="end" onClick={() => { close(); navigate(`/shop?tab=game-shops&applicationId=${applicationId}`); }}>
      {t("HDT/rg", { applicationName })}</Button>}
    {selection && storefront && <ProductDialog storefront={storefront} selection={selection} select={select} giftRecipientId={own ? undefined : userId} />}
  </>;
}

function Panel({ label, children }: { label: string; children: ReactNode }) {
  return <div className="callGiftPanel" role="dialog" aria-label={label} onClick={(event) => event.stopPropagation()}>{children}</div>;
}

export function TileGift({ userId }: { userId: string }) {
  const { shop } = useCallGame(userId);
  const own = useCurrentUser()?.id === userId, label = t("wg/30i");
  const [open, setOpen] = useState(false);
  if (!shop || own) return null;
  return <Popout position="left" align="bottom" animation="fade" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <Panel label={label}><GiftItems userId={userId} applicationId={shop} close={closePopout} /></Panel>}>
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
  return <Popout position="bottom" align="center" animation="fade" renderPopout={({ closePopout }) => <Panel label={stats.shown && !shop ? t("EKR8Ps") : label}>
    {stats.shown && <CallStats user={user} applicationId={applicationId} stats={stats} close={closePopout} />}
    {shop ? <GiftItems userId={userId} applicationId={shop} close={closePopout} /> :
      openGame && <Button fullWidth onClick={() => { closePopout(); openGame(); }}>{t("ajHoOr")}</Button>}
  </Panel>}>
    <button type="button" className="callGiftButton wc-focus-ring" onClick={() => { if (fresh) void dismissDiscoveryContent(badge).catch(showStatusError); }}>
      {image ? <img src={image} alt="" /> : <Icon size="xs" aria-hidden />}{label}{fresh && <NewBadge />}</button>
  </Popout>;
}
