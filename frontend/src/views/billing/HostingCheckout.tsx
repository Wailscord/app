import { useEffect, useState } from "react";
import { Button, Modal, Spinner } from "@/components/common";
import { t } from "@/i18n";
import { codedLinkSession } from "@/stores/codedLinks";
import { useHostingEnabled } from "@/stores/gameServerAccess";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { billingSessionId } from "./data";
import { hostingError, prepareHostingCheckout, type HostingOrder, type HostingReview } from "./hosting";
import { pendingSubscription } from "./subscriptionSettlement";
import { SubscriptionCheckout } from "./SubscriptionCheckout";
import { useBillingError } from "./BillingNotice";

export type { HostingOrder } from "./hosting";

export function HostingCheckout({ order, onBack, onClose, onComplete }: {
  order: HostingOrder; onBack(): void; onClose(): void; onComplete(): void;
}) {
  const account = useUserStore((state) => state.currentUserId);
  const auth = useUserStore((state) => state.authSession);
  const gateway = useLurkingStore();
  const [login] = useState(codedLinkSession);
  const [review, setReview] = useState<HostingReview>();
  const [error, setError, content] = useBillingError(undefined, onClose);
  const authorized = useHostingEnabled() && !!auth && gateway.connected && !!gateway.sessionId && account === order.account &&
    order.session === billingSessionId() && !login.aborted;
  useEffect(() => {
    if (!authorized) return;
    let mounted = true;
    async function open() {
      try {
        if (!order.current()) throw new Error(t("teWe5G"));
        const pending = pendingSubscription({ account: order.account, order })?.checkout;
        if (pending) {
          if (!("order" in pending) || pending.login.aborted || pending.order.gameId !== order.gameId ||
              pending.order.skuId !== order.skuId || pending.order.active?.serverId !== order.active?.serverId ||
              pending.order.serverName.trim() !== order.serverName.trim() || pending.order.regionId !== order.regionId) throw new Error(t("TfxqUO"));
          setReview({ ...pending, order });
          return;
        }
        const quote = await prepareHostingCheckout(order, undefined, undefined, () => mounted);
        if (mounted) setReview(quote);
      } catch (reason) { if (mounted) setError(hostingError(reason)); }
    }
    void open();
    return () => { mounted = false; };
  }, [order, authorized]);
  useEffect(() => { if (!authorized) onClose(); }, [authorized, onClose]);
  if (!authorized) return null;
  if (review) return <SubscriptionCheckout initial={review} onBack={onBack}
    onClose={(completed) => completed && !login.aborted && order.current() ? onComplete() : onClose()} />;
  return <Modal title={t("Whxhpm")} onClose={onClose} footer={<Button variant="secondary" onClick={onBack}>{t("13/7kX")}</Button>}>
    {error ? <div role="alert">{content}</div> : <Spinner aria-label={t("pfChQr")} />}
  </Modal>;
}
