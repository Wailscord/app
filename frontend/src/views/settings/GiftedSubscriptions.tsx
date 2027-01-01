import { useEffect, useState } from "react";
import { Button, ConfirmModal, Modal, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import type { GiftedSubscription } from "@/stores/actions/billing";
import { api } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { getRelationship } from "@/stores/relationship";
import { getUser, upsertUser, useUser } from "@/stores/user";
import { displayName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { itemsPrice } from "@/views/guildSpace/boosts/itemsPrice";
import { purchaseFields, type PaymentSource } from "../billing/data";
import { prepareSavedPayment } from "../billing/provider";
import { PaymentMethod } from "./RoleMemberships";

interface Page { session: PrivatePanelSession; reload(): void }

const HOUR = 3_600_000;
const giftPlans: Readonly<Record<string, "DLvbaf" | "eXhipA">> = { "1557530423154966550": "DLvbaf", "1557530423154966551": "eXhipA" };
const giftSku = "1557530423154966548";
const path = (id: string) => `/users/@me/billing/subscriptions/${id}`;

export function giftState({ status, canceled_at: canceledAt, gift_subscription: gift }: GiftedSubscription) {
  const canceled = canceledAt != null;
  if (gift.status === 1) return { kind: "pending", cancel: status === 1 && !canceled, resubscribe: canceled } as const;
  if (status === 2 || status === 7) return { kind: "failed", cancel: false, resubscribe: false } as const;
  if (canceled || gift.status === 3) return { kind: "canceled", cancel: false, resubscribe: gift.status === 2 } as const;
  return { kind: "active", cancel: status === 1, resubscribe: false } as const;
}

async function update(session: PrivatePanelSession, subscription: GiftedSubscription, change: Record<string, unknown>) {
  const { items, currency, payment_source_id: source } = subscription;
  const plans = await session.request<BoostPlan[]>("GET", `/store/published-listings/skus/${giftSku}/subscription-plans`, undefined, source ? { payment_source_id: [source] } : undefined);
  await api("PATCH", path(subscription.id), { payment_source_token: null, ...change, ...purchaseFields(),
    expected_invoice_price: { amount: 0, currency }, expected_renewal_price: itemsPrice(items, plans, currency, source) },
  undefined, undefined, undefined, session.assertCurrent);
}

async function changeSource(session: PrivatePanelSession, subscription: GiftedSubscription, source: PaymentSource) {
  const payment = await prepareSavedPayment(null, session.account, source, true, session.assertCurrent);
  await update(session, subscription, { payment_source_id: source.id, ...payment });
}

function Actions({ session, subscription, recipient, reload }: Page & { subscription: GiftedSubscription; recipient?: string }) {
  const { kind, cancel, resubscribe } = giftState(subscription);
  const [dialog, setDialog] = useState<"cancel" | "payment">();
  const [busy, setBusy] = useState(false);
  const close = () => setDialog(undefined);
  async function restart() {
    setBusy(true);
    try { await update(session, subscription, { status: 1 }); reload(); }
    catch { showToast(t("5mlOCW"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  return <>
    {kind === "failed" && <Button size="small" onClick={() => setDialog("payment")}>{t("7spYft")}</Button>}
    {resubscribe && <Button size="small" submitting={busy} onClick={() => void restart()}>{t("iIvF2z")}</Button>}
    {cancel && <Button size="small" variant="secondary" onClick={() => setDialog("cancel")}>{t("ETE/oC")}</Button>}
    {dialog === "cancel" && <ConfirmModal title={t("LZunzZ")} confirmText={t("cY+Oob")} cancelText={t("3T+pGu")} variant="danger" onClose={close}
      onConfirm={async () => { session.assertCurrent(); await api("DELETE", path(subscription.id)); reload(); }}>
      {kind === "pending" || !recipient ? t("1T/Qjw") : t("VPktVS", { endDate: new Date(subscription.current_period_end), username: recipient })}
    </ConfirmModal>}
    {dialog === "payment" && <Modal title={t("7spYft")} size="small" onClose={close}>
      <PaymentMethod session={session} current={subscription.payment_source_id} change={(source) => changeSource(session, subscription, source)} reload={reload} />
    </Modal>}
  </>;
}

function GiftedRow({ session, subscription, reload }: Page & { subscription: GiftedSubscription }) {
  const { kind, resubscribe } = giftState(subscription);
  const { gift_subscription: gift, items } = subscription;
  const id = kind !== "pending" && snowflake(gift.recipient_user_id) ? gift.recipient_user_id : "";
  const user = useUser(id);
  useEffect(() => {
    if (!id || getUser(id)) return;
    api<User>("GET", `/users/${id}`).then((found) => { if (found.id === id) upsertUser(found); }, () => {});
  }, [id]);
  const recipient = user && displayName(user, null, getRelationship(user.id));
  const plan = giftPlans[items[0]?.plan_id];
  const [now] = useState(Date.now);
  const details = [
    kind === "pending" ? t("nZBvUR", { hours: Math.max(0, Math.floor((Date.parse(gift.acceptance_expires_at) - now) / HOUR)) }) : recipient && t("kVUGot", { username: recipient }),
    kind === "active" && t("MR4VnX", { renewalDate: new Date(subscription.current_period_end) }),
  ].filter(Boolean);
  const status = kind === "failed" ? "nZIlOV" : kind === "canceled" || kind === "pending" && resubscribe ? "bWW0Gp" : undefined;
  return <div className="giftedSubscription">
    <div className="giftedSubscriptionInfo">
      <span className="giftedSubscriptionIcon" aria-hidden><NitroWheelIcon size="md" color="currentColor" /></span>
      <div>
        <Text variant="body-md/semibold" lineClamp={1}>{plan ? t(plan, { intervalCount: 1 }) : t("lG6a5x")}</Text>
        {details.length > 0 && <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{details.join(" · ")}</Text>}
      </div>
    </div>
    <div className="giftedSubscriptionActions">
      {status && <Text variant="body-md/medium" color="text-feedback-warning">{t(status)}</Text>}
      <Actions session={session} subscription={subscription} recipient={recipient} reload={reload} />
    </div>
  </div>;
}

export function GiftedSubscriptions({ session, subscriptions, reload }: Page & { subscriptions: readonly GiftedSubscription[] }) {
  return <section className="giftedSubscriptions">
    <Text variant="body-lg/medium" color="text-strong">{t("HLHZSh")}</Text>
    <div>{subscriptions.map((subscription) => <GiftedRow key={subscription.id} session={session} subscription={subscription} reload={reload} />)}</div>
  </section>;
}
