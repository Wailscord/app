import { useEffect, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { navigate } from "@/router";
import { proxied } from "@/platform/native";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { billingError, billingMoney } from "@/views/billing/data";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { closeSettings } from "@/views/settings/store";
import { Celebration, useAction } from "./CancelFlow";
import { directResubscribe, loadNitroMembership, planPrice, resubscribeNitro, type NitroMembership } from "./data";
import { LossList } from "./LossList";
import type { NitroSubscription } from "./model";
import { trialPrice } from "./offers";
import "./nitroSubscription.css";

export function reinstateText({ plan, renewal, ...membership }: NitroMembership, classic: boolean) {
  const amount = planPrice(membership, plan.id) ?? plan.price, { currency } = membership.subscription;
  const price = billingMoney(amount, currency);
  if (plan.interval === 2) return tx(classic ? "O7JRza" : "0y5kAG", { price });
  const discount = renewal.invoice_items?.find((item) => item.subscription_plan_id === plan.id)?.discounts?.find((entry) => entry.type === 1)?.amount;
  if (discount != null) return tx("1/ucvu", { discountPrice: billingMoney(amount - discount, currency), defaultPrice: price });
  if (classic) return tx("rbwRlf", { price });
  return plan.interval_count === 1 ? tx("C9oRCx", { price }) : tx("TmmTgl", { price, intervalCount: plan.interval_count });
}

function Uncancel({ days, classic, onClose }: { days: number; classic: boolean; onClose(): void }) {
  const [state, setState] = useState<{ session: PrivatePanelSession; membership: NitroMembership }>();
  const { busy, error: failure, run } = useAction();
  const [done, setDone] = useState(false);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const session = privatePanelSession(() => mounted);
      const rows = await session.request<NitroSubscription[]>("GET", "/users/@me/billing/subscriptions");
      const subscription = rows.find((row) => row.type === 1 && row.user_id === session.account && row.status === 3);
      if (!subscription) return onClose();
      const membership = await loadNitroMembership(session, subscription);
      if (mounted) setState({ session, membership });
    };
    load().catch((failure: unknown) => { if (mounted) setLoadError(billingError(failure)); });
    return () => { mounted = false; };
  }, []);
  const error = failure || loadError;
  if (done) return <Celebration onClose={onClose} />;
  const keep = () => {
    if (!state) return;
    if (!directResubscribe(state.membership)) { onClose(); openNitroPurchase(); return; }
    void run(async () => { await resubscribeNitro(state.session, state.membership); setDone(true); });
  };
  return <Modal title={t(classic ? "Sngnzg" : "tdvIlU", { daysLeft: days })} subtitle={tx(classic ? "6Su2Xb" : "lE+P8X")} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("XDpS4K")}</Button><Button disabled={!state} submitting={busy} onClick={keep}>{t("2+luBl")}</Button>
  </>}>
    <LossList tier={classic ? "classic" : "nitro"} onClose={onClose} />
    <div className="nitroPreview">{error ? <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text> :
      state ? <Text variant="body-sm/normal">{reinstateText(state.membership, classic)}</Text> : <Spinner aria-label={t("pfChQr")} />}</div>
  </Modal>;
}
export function openUncancelWinback(days: number, premiumType: number | undefined) {
  openModal((close) => <Uncancel days={days} classic={premiumType === 1} onClose={close} />);
}

function GiftEnding({ days, onClose }: { days: number; onClose(): void }) {
  return <Modal title={t("WjvJ4R", { daysLeft: days })} subtitle={tx("JCzxmU")} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("WAI6xu")}</Button>
    <Button onClick={() => { onClose(); openNitroPurchase(); }}>{t("YScQSF")}</Button>
  </>}>
    <LossList tier="nitro" onClose={onClose} />
    <div className="nitroPreview"><Text variant="body-sm/normal">{t("j5nCPU")}</Text></div>
  </Modal>;
}
export function openGiftEnding(days: number) {
  openModal((close) => <GiftEnding days={days} onClose={close} />);
}

const artwork = "https://cdn.discordapp.com/assets/content/";
export function openReverseTrial(kind: "initial" | "followup", dismiss: () => void) {
  const followup = kind === "followup", price = trialPrice();
  openModal((close) => {
    const leave = () => { dismiss(); close(); };
    const explore = () => { leave(); closeSettings(); navigate("/store"); };
    return <Modal aria-label={t(followup ? "M/ytwa" : "Xm5q5l")} onClose={leave} size="medium" paddingSize="lg" className="reverseTrial">
      <img alt="" src={proxied(`${artwork}${followup ? "f7cf8ffdd8a0357829b6e27c4ae850ad7601bcd454fa80d64ea21454351bfcc3" : "0fd43f7e4e4408e8dcd461685e82ba9be4aef3381402dd1b8dc3fcf20e42d8bb"}.png`)} />
      <Text tag="h2" variant="nitro-md" color="text-strong">{t(followup ? "M/ytwa" : "Xm5q5l")}</Text>
      <Text variant="body-md/normal" color="text-subtle">{followup ? t("xMkRkc", { price }) : t("svsMII")}</Text>
      <div className="reverseTrialActions">{followup ? <>
        <Button variant="secondary" onClick={explore}>{t("j7LkaR")}</Button>
        <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { leave(); openNitroPurchase(); }}>{t("mPWeSh", { price })}</Button>
      </> : <>
        <Button variant="secondary" onClick={() => window.open("https://support.discord.com/hc/articles/115000435108", "_blank")}>{t("WHWwCY")}</Button>
        <Button icon={NitroWheelIcon} onClick={explore}>{t("mHF+AF")}</Button>
      </>}</div>
    </Modal>;
  });
}
