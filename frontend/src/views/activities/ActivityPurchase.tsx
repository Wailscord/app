import { useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import type { ActivityPayment } from "../billing/activityPayment";
import { SubscriptionCheckout } from "../billing/SubscriptionCheckout";
import { GameCommerceCheckout } from "../gameProfile/commerce/Checkout";
import "../gameProfile/commerce/commerce.css";
import { prepareActivityOrder, type PurchaseOutcome, type PurchaseTarget } from "./purchase";

type Order = Awaited<ReturnType<typeof prepareActivityOrder>>;

export function ActivityPurchase({ target, review, opened, finish }: {
  target: PurchaseTarget; review: ActivityPayment; opened(): Promise<void>; finish(result: PurchaseOutcome): void;
}) {
  const [order, setOrder] = useState<Order | null>();
  const receipt = useRef<string[]>(undefined);
  const acknowledged = useRef<Promise<void>>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, review.signal]);
    void prepareActivityOrder(target, { ...review, signal }).then((value) => {
      if (!signal.aborted) setOrder(value);
    }, () => { if (!signal.aborted) setOrder(null); });
    return () => controller.abort();
  }, [target, review]);
  useEffect(() => {
    if (!order || !("tier" in order) || acknowledged.current) return;
    acknowledged.current = opened();
    void acknowledged.current.catch(() => finish({ outcome: "failed" }));
  }, [order, opened, finish]);

  if (!order) {
    const close = () => finish({ outcome: order === null ? "failed" : "canceled" });
    return <Modal title={order === null ? t("0Bf80I") : target.application.name} size="small" onClose={close}
      footer={<Button onClick={close}>{t(order === null ? "cpT0Cq" : "4gTnU0")}</Button>}>
      {order === null ? <Text role="alert">{t("omH3bq")}</Text> : <Spinner />}
    </Modal>;
  }
  if ("tier" in order) return <SubscriptionCheckout initial={order} activity={review} onClose={() => {
    void acknowledged.current?.then(() => finish({ outcome: "subscription" }), () => {});
  }} />;
  return <GameCommerceCheckout applicationId={target.application.id} skuId={target.skuId} gift={false} catalog={order} activity={review}
    onCompleted={(tx) => { receipt.current = tx.activityReceipt(); }}
    onClose={() => finish(receipt.current ? { outcome: "purchased", ids: receipt.current } : { outcome: "canceled" })} />;
}
