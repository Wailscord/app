import { useRef, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { assetURL } from "@/utils/cdn";
import { billingMoney, type PaymentSource } from "@/views/billing/data";
import { authenticatePayment } from "@/views/billing/provider";
import { openModal } from "@/views/menus/shared";
import { useQuestTheme } from "@/views/quests/QuestParts";
import "./nitroSubscription.css";

export interface PendingPayment { id: string; amount: number; currency: string; description: string; payment_source?: PaymentSource }
type Step = "review" | "authenticated" | "canceled" | "failed";
const art: Readonly<Record<"light" | "dark", Record<Step, string>>> = {
  light: { review: "cd694220801c590b.svg", authenticated: "2d7e4623239b7add.svg", canceled: "1d0f9bce7107cd19.svg", failed: "1d0f9bce7107cd19.svg" },
  dark: { review: "bdca7fcef55d224e.svg", authenticated: "5fcf9def81b3e3df.svg", canceled: "7b29b27004afacd0.svg", failed: "7b29b27004afacd0.svg" },
};
const titles: Readonly<Record<Step, MessageKey>> = { review: "N65ZrW", authenticated: "DPgrRk", canceled: "xypuIv", failed: "uEoQdA" };

export function PaymentAuthentication({ payment, account, assertCurrent, onClose }: { payment: PendingPayment; account: string; assertCurrent(): void; onClose(): void }) {
  const images = art[useQuestTheme()];
  const [step, setStep] = useState<Step>("review");
  const [busy, setBusy] = useState<"void" | "verify">();
  const running = useRef(false);
  const run = async (kind: "void" | "verify", action: () => Promise<Step>, failed: Step) => {
    if (running.current) return;
    running.current = true; setBusy(kind);
    try { assertCurrent(); setStep(await action()); }
    catch (error) { if (error instanceof DOMException && error.name === "AbortError") onClose(); else setStep(failed); }
    finally { running.current = false; setBusy(undefined); }
  };
  const release = () => api("POST", `/users/@me/billing/payments/${payment.id}/void`);
  const cancel = () => run("void", async () => { await release(); return "canceled"; }, "canceled");
  const verify = () => run("verify", async () => { await authenticatePayment(null, account, payment.id, payment.payment_source, undefined, undefined, assertCurrent); return "authenticated"; }, "failed");
  const abandon = async () => { assertCurrent(); await release(); };
  const close = () => {
    if (step === "review") void abandon().catch(() => undefined);
    onClose();
  };
  const values = { price: billingMoney(payment.amount, payment.currency), item: payment.description };
  return <Modal title={t(titles[step])} onClose={close} dismissable={!busy} footer={step === "review" ? <>
    <Button variant="secondary" disabled={busy === "verify"} submitting={busy === "void"} onClick={() => void cancel()}>{t("2NeVoY")}</Button>
    <Button disabled={busy === "void"} submitting={busy === "verify"} onClick={() => void verify()}>{t("VAqBoE")}</Button>
  </> : <Button onClick={close}>{t("cpT0Cq")}</Button>}>
    <img className="paymentAuthArt" alt="" src={assetURL(images[step])} />
    <Text variant="body-md/normal">{step === "review" ? tx("RoxWET", values) : step === "authenticated" ? t("PZskfs") : step === "canceled" ? tx("j0tI/b", values) : t("BAr3rB")}</Text>
  </Modal>;
}
export function openPaymentAuthentication(payment: PendingPayment, account: string, assertCurrent: () => void, closed: () => void) {
  openModal((close) => <PaymentAuthentication payment={payment} account={account} assertCurrent={assertCurrent} onClose={() => { closed(); close(); }} />);
}
