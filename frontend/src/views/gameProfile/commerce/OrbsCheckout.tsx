import { useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { getLocale, t } from "@/i18n";
import { OrbsIcon } from "@/icons";
import { BillingOrderNotice, useBillingError } from "@/views/billing/BillingNotice";
import { refreshOrbBalance } from "@/stores/orbs";
import type { ShopProduct } from "@/stores/actions/shop";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { CheckoutItem, CheckoutTotal } from "@/views/billing/OrderSummary";
import { GameCommerceReceipt, itemKind } from "./Checkout";
import { guardCheckout } from "./data";
import { OrbPurchase, pendingOrbPurchase } from "./orbs";
import { refreshCommerceEntitlements } from "./store";
import { GameCommercePurchaseLegal } from "./Legal";
import { useCheckoutTestMode } from "./useCheckoutTestMode";
import { isOrbsOnly } from "@/stores/shopOffers";
import { useGameReviewEligibility } from "./eligibility";

function OrbAmount({ amount }: { amount?: number | null }) {
  return <span className="checkoutOrbs"><OrbsIcon width={16} height={16} aria-hidden />{amount?.toLocaleString(getLocale())}</span>;
}
export function GameCommerceOrbsCheckout({ applicationId, skuId, catalog, product, assertOffer, onUse, onCompleted, onClose }: {
  assertOffer?: () => void;
  applicationId: string; skuId: string; catalog?: "collectibles"; product?: ShopProduct; onUse?: () => Promise<void>; onCompleted?: () => void | Promise<void>; onClose: () => void;
}) {
  const [purchase] = useState(() => pendingOrbPurchase(applicationId, skuId, catalog) ?? new OrbPurchase(applicationId, skuId, catalog, assertOffer));
  useCheckoutTestMode(purchase.scope, onClose);
  const [, render] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError, errorContent] = useBillingError(purchase.order, onClose);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    if (purchase.state === "pending") { setReady(true); return; }
    purchase.prepare().then(() => { if (active) setReady(true); }, (reason) => { if (active) setError(reason); });
    return () => { active = false; };
  }, [purchase, attempt]);
  const completed = purchase.state === "completed", pending = purchase.state === "pending";
  const { checking, denied } = useGameReviewEligibility(applicationId, skuId, !catalog && ready && purchase.state === "review");
  const constrained = !!purchase.order && (purchase.order.unsatisfied_constraints.length > 0 || purchase.order.error != null);
  const total = purchase.order?.billing_facet.invoice_preview.total;
  const purchaseButtonText = t("wmcDyu");
  const kind = !catalog ? t("qwSlCO") : product && isOrbsOnly(product) ? t("0TmQRG") : itemKind(catalog, product);
  async function submit() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      if (pending) await purchase.check(); else await purchase.submit();
      guardCheckout(purchase.scope);
      if (purchase.state === "completed") {
        await Promise.all([refreshOrbBalance(), ...(!catalog ? [refreshCommerceEntitlements(applicationId)] : []), onCompleted?.()]);
        guardCheckout(purchase.scope);
      }
    } catch (reason) { setError(reason); }
    finally { lock.current = false; setBusy(false); render((value) => value + 1); }
  }
  async function refresh() {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await purchase.refresh(); }
    catch (reason) { setError(reason); }
    finally { lock.current = false; setBusy(false); render((value) => value + 1); }
  }
  if (completed) return <GameCommerceReceipt applicationId={applicationId} skuId={skuId} applicationName={purchase.applicationName} itemName={purchase.itemName ?? ""}
    catalog={catalog} product={product} orbs onUse={onUse} onClose={onClose} error={error} />;
  return <Modal title={t("q9EGps")} className="gameCheckout" onClose={onClose} dismissable={!busy} footer={ready && !denied ? <Button variant="success" submitting={busy} title={total == null ? t("c/rcUu") : undefined} disabled={!pending && (checking || constrained || total == null || purchase.balance == null || !purchase.testMode && total > purchase.balance)} onClick={() => void submit()}>{pending ? t("wzzjk9") : purchaseButtonText}</Button> : undefined}>
    {!ready && !error && <Spinner />}
    {ready && <div className="checkoutReview gameOrbsReview">
      {purchase.testMode && <InlineNotice type="warning">{t("OvMyMd")}</InlineNotice>}
      <CheckoutItem label={purchase.itemName} description={kind} price={<OrbAmount amount={total} />}
        graphic={product && <div className="checkoutPreview"><ShopPreview product={product} /></div>} />
      <CheckoutTotal label={t("y0WGqP")} value={<OrbAmount amount={purchase.balance} />} />
      <BillingOrderNotice order={purchase.order} scope={purchase.scope} fallback="fqJZ11" onRecovered={onClose} />
      {constrained && !pending && !denied && <Button variant="secondary" disabled={busy} onClick={() => void refresh()}>{t("w3ND8L")}</Button>}
      {denied ? <p role="alert">{t("IqlPbQ")}</p> : pending ? <p role="status">{t("ZF+8W4")}</p> :
        <GameCommercePurchaseLegal applicationId={applicationId} applicationName={purchase.applicationName} gift={false} orbs purchaseButtonText={purchaseButtonText} catalog={catalog} />}
    </div>}
    {error && <div role="alert">{errorContent}{!ready && <Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button>}</div>}
  </Modal>;
}
