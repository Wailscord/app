import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/common";
import type { User } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { GiftIcon } from "@/icons";
import { getChannel, getDMChannelId } from "@/stores/channel";
import { useExperimentBucket } from "@/stores/experiments";
import { isFriend } from "@/stores/relationship";
import { useCurrentUser } from "@/stores/user";
import { GameCommerceCheckout } from "@/views/gameProfile/commerce/Checkout";
import { useStorefrontConfig } from "@/views/gameProfile/commerce/store";
import type { ProfileWishlist } from "@/views/profile/contentTypes";
import { Line, type WishlistProduct } from "@/views/profile/wishlistProducts";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { GiftPanel } from "./giftSale";
import { canStartGift, giftOffer, giftProducts, type GiftOffer } from "./giftWishlistData";
import { giftPanel } from "./target";
import "@/views/gameProfile/commerce/commerce.css";

const NitroGift = lazy(() => import("./NitroGift"));

interface Props { product: WishlistProduct; wishlist: ProfileWishlist; recipient: User; short?: boolean }

export function WishlistGift({ product, wishlist, recipient, short }: Props) {
  const own = useCurrentUser()?.id === recipient.id;
  const shops = useStorefrontConfig()?.value?.storefronts;
  const blocked = useExperimentBucket("2026-03-block-purchases") === 1;
  const hidden = useStreamerMode(hidePersonalInformation);
  const [busy, setBusy] = useState(false);
  const [checkout, setCheckout] = useState<GiftOffer | GiftPanel>();
  const mounted = useRef<AbortController>(undefined);
  useEffect(() => {
    const controller = mounted.current = new AbortController();
    return () => controller.abort();
  }, []);
  const item = useMemo(() => giftProducts({ ...wishlist, wishlist_items: [product.row] }, new Set(shops?.map((shop) => shop.application_id)), Date.now()).products[0],
    [product, wishlist, shops]);
  const nitro = product.row.sku_product_line === Line.nitro;
  const conversation = nitro && isFriend(recipient.id) ? getChannel(getDMChannelId(recipient.id)) : undefined;
  if (!item || own || blocked || hidden || nitro && !conversation) return null;
  const close = () => setCheckout(undefined);
  async function start() {
    const signal = mounted.current?.signal;
    if (busy || !item || !signal) return;
    if (conversation) {
      setCheckout(giftPanel(conversation, () => !signal.aborted, recipient.id));
      return;
    }
    setBusy(true);
    const offer = await giftOffer(item, signal).catch(() => undefined);
    if (signal.aborted) return;
    setBusy(false);
    if (offer && canStartGift(item, offer)) setCheckout(offer);
    else showToast(t("RWouSQ"), { kind: "error" });
  }
  return <>
    <Button className="up-wishGift" size="small" submitting={busy} icon={GiftIcon} onClick={() => void start()}>{t(short ? "3wFtNJ" : "ilhtIa")}</Button>
    {checkout && (!("deadline" in checkout) ? <Suspense fallback={null}><NitroGift panel={checkout} recipient={recipient} onClose={close} /></Suspense> :
      <GameCommerceCheckout applicationId={item.applicationId} skuId={item.row.sku_id} gift giftRecipientId={recipient.id}
        catalog={checkout.product ? "collectibles" : undefined} product={checkout.product} onClose={close} />)}
  </>;
}
