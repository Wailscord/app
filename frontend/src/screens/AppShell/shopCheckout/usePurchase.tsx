import { useCallback, useRef, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { applyShopProduct, claimShopProduct, COLLECTIBLES_APPLICATION_ID, type ShopProduct } from "@/stores/actions/shop";
import { billingError } from "@/views/billing/data";
import { GameCommerceCheckout } from "@/views/gameProfile/commerce/Checkout";
import { commerceAccount, guardCheckout, pendingGamePurchase, type GiftDelivery } from "@/views/gameProfile/commerce/data";
import { GameCommerceOrbsCheckout } from "@/views/gameProfile/commerce/OrbsCheckout";
import { GiftCustomization } from "./GiftCustomization";

type Checkout = "fiat" | "gift" | "orbs";
const applied = { 0: "zOA4ax", 1: "SWm2ai", 2: "gOzMvx", 3: "lOF4zR" } as const;

export function usePurchase(product: ShopProduct, refresh: () => void | Promise<void>, giftRecipientId?: string) {
  const [scope] = useState(commerceAccount);
  const [checkout, setCheckout] = useState<Checkout>();
  const [busy, setBusy] = useState(false);
  const [claim, setClaim] = useState<"TYw+9s" | "Pg1UP5">();
  const [error, setError] = useState("");
  const [delivery, setDelivery] = useState<GiftDelivery>();
  const lock = useRef(false);
  const close = () => { setCheckout(undefined); setDelivery(undefined); };
  const guard = useCallback(() => guardCheckout(scope), [scope]);
  async function completed() { guard(); await refresh(); }
  async function apply() {
    guard();
    await applyShopProduct(product.sku_id);
    guard();
    showToast(t(applied[product.type as keyof typeof applied] ?? "tf1ZZ4"), { kind: "success", durationMs: 6000 });
  }
  async function act(kind: "claim" | "apply") {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      guard();
      if (kind === "apply") await apply();
      else { setClaim("TYw+9s"); await claimShopProduct(product.sku_id); await completed(); setClaim("Pg1UP5"); }
    } catch (reason) { setClaim(undefined); setError(billingError(reason)); }
    finally { lock.current = false; setBusy(false); }
  }
  const target = { applicationId: COLLECTIBLES_APPLICATION_ID, skuId: product.sku_id, catalog: "collectibles", product, onUse: apply, onCompleted: completed, onClose: close } as const;
  const choosing = checkout === "gift" && !delivery && !pendingGamePurchase(COLLECTIBLES_APPLICATION_ID, product.sku_id, "collectibles");
  const ui = <>
    <span role="status" className="hiddenVisually">{claim && t(claim)}</span>
    {error && <p role="alert">{error}</p>}
    {checkout === "orbs" ? <GameCommerceOrbsCheckout {...target} /> :
      choosing ? <GiftCustomization product={product} recipientId={giftRecipientId} onContinue={setDelivery} onClose={close} /> :
      checkout && <GameCommerceCheckout {...target} gift={checkout === "gift"} giftRecipientId={checkout === "gift" ? giftRecipientId : undefined} delivery={delivery} />}
  </>;
  return { busy, guard, setError, act, open: setCheckout, ui };
}
