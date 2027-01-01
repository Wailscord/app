import { useState, type MouseEvent } from "react";
import { Button, Modal, Text, Tooltip, cx } from "@/components/common";
import { announce } from "@/components/common/announce";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { showToast } from "@/extensions/registry";
import { HeartIcon, HeartOutlineIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { changeWishlist, loadMyWishlist, nitroWishlistSku, useMyWishlist, useOwnerWishlist, type WishlistChange } from "@/stores/actions/wishlist";
import { canShowDiscoveryContent, DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { openPeopleModal } from "./modalHost";
import { openUserProfileModal } from "./UserProfileModal";
import { ProductArt } from "./ProfileWishlist";
import { wishlistProducts } from "./wishlistProducts";
import "./wishlistButton.css";

const nux = DiscoveryContent.WISHLIST_NUX_TOOLTIP_AND_MODAL;
const iconSize = { xs: "xxs", sm: "xs", md: "refresh_sm" } as const;
interface Props {
  skuId: string;
  productName: string;
  size?: keyof typeof iconSize;
  variant?: "default" | "secondary" | "overlay-secondary";
  disabled?: boolean;
  hiddenUntilHover?: boolean;
  className?: string;
  tabIndex?: number;
  profile?: boolean;
  onRemoved?: () => void;
}

function FirstAddition({ id, onClose }: { id: string; onClose: () => void }) {
  const user = useCurrentUser();
  const list = useMyWishlist((s) => s.list);
  const reduced = useReducedMotion();
  if (!list || !user || list.user_id !== user.id) return null;
  const product = wishlistProducts(list, false).find(({ row }) => row.sku_id === id);
  return <Modal title={t("L4Wg3B")} subtitle={t("SXb73A")} onClose={onClose} size="small" footer={<>
    <Button variant="secondary" onClick={() => { onClose(); openUserProfileModal(user.id, undefined, "wishlist"); }}>{t("TxBQzD")}</Button>
    <Button onClick={onClose}>{t("tM4PUv")}</Button>
  </>}>
    <div className="up-firstWish" aria-hidden>{id === nitroWishlistSku ?
      <img src={proxied("https://cdn.discordapp.com/assets/content/fcbf9bc0369f1e5b7bdccc5f756c1bd2fa95bb2d2fc05886daaba07c1ca3bb27.svg")} alt="" /> :
      product && <ProductArt product={product} user={user} active reduced={reduced} />}</div>
  </Modal>;
}

export async function applyWishlistChange(state: ReturnType<typeof useMyWishlist.getState>, change: WishlistChange, intro = false) {
  try {
    await changeWishlist(state, change);
  } catch (error) {
    if (state.session === useMyWishlist.getState().session && !(error instanceof DOMException && error.name === "AbortError")) {
      showToast(t("F8FvUy"), { kind: "error" });
    }
    return false;
  }
  if (state.session !== useMyWishlist.getState().session) return false;
  if (change.kind === "add" && intro && canShowDiscoveryContent(nux)) {
    openPeopleModal((close) => <FirstAddition id={change.sku} onClose={close} />);
    void dismissDiscoveryContent(nux).catch(() => undefined);
  } else if (change.kind === "add" || change.kind === "remove") {
    announce(t(change.kind === "add" ? "3T2jbf" : "DSXOiP"));
  }
  return true;
}

export function WishlistButton({ skuId, productName, size = "md", variant = "default", disabled, hiddenUntilHover, className, tabIndex, profile, onRemoved }: Props) {
  const state = useOwnerWishlist();
  const reduced = useReducedMotion();
  const halloween = useExperimentBucket("2026-09-halloween-wishlisting-animation") === 1;
  const [animating, animate] = useState<string>();
  const pressed = state.list?.wishlist_items.some((item) => item.sku_id === skuId) === true;
  const added = animating === skuId && !reduced;
  const busy = state.pending || !!state.loading;
  const retry = !state.loaded && !!state.error;
  const blocked = disabled || busy || (!state.loaded && !retry);
  const intro = useDiscoveryContent(nux, !disabled && !pressed && state.loaded);
  const tip = retry ? t("w3ND8L") : disabled ? t(profile ? "nKA6v8" : "50TX9k") : pressed ? t(profile ? "19b82d" : "yr9TTf") :
    intro ? <><Text variant="body-sm/semibold" color="none">{t("47Rhc3")}</Text>{t(profile ? "5B3F2W" : "PXjA0b")}</> :
    t(profile ? "Hcgz2S" : skuId === nitroWishlistSku ? "cjmnm6" : "8DkMEQ");
  const Icon = pressed || added ? HeartIcon : HeartOutlineIcon;
  function toggle(event: MouseEvent) {
    event.stopPropagation();
    if (blocked) return;
    if (retry) { void loadMyWishlist().catch(() => undefined); return; }
    animate(pressed || reduced ? undefined : skuId);
    const keyboard = event.detail === 0;
    void applyWishlistChange(state, { kind: pressed ? "remove" : "add", sku: skuId }, intro).then((ok) => {
      if (ok && pressed && keyboard) onRemoved?.();
      if (!ok) animate(undefined);
    });
  }
  return <Tooltip text={tip} labelChild={false}>
    <button type="button" className={cx("up-heart wc-focus-ring", `up-heart-${size}`, `up-heart-${variant}`, className,
      (profile || !pressed) && hiddenUntilHover && "up-heartHover", added && "up-heartAdded", !pressed && !reduced && "up-heartMotion")}
      aria-label={retry ? t("w3ND8L") : t("7kFjeK", { productName })} aria-pressed={pressed} aria-disabled={!!blocked} aria-busy={busy}
      tabIndex={tabIndex} onClick={toggle} onPointerDown={(event) => event.stopPropagation()}>
      <span className="up-heartIcon"><Icon size={iconSize[size]} color="currentColor" /></span>
      {added && (halloween ? <img className="up-heartSeason" alt="" draggable={false} onAnimationEnd={() => animate(undefined)}
        src={proxied("https://cdn.discordapp.com/assets/content/7f66bcf14a6000b54874d74ee5a72fbbaec3d5944edfd7d6e9b3d597d3dbbaf2.png")} /> :
        <span className="up-heartPulse" onAnimationEnd={() => animate(undefined)}><HeartIcon size={iconSize[size]} color="currentColor" /></span>)}
    </button>
  </Tooltip>;
}
