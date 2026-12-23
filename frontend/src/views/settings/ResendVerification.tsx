import { lazy, Suspense, useState } from "react";
import { Button, Modal } from "@/components/common";
import { t, tx } from "@/i18n";
import { maskContact, resendVerificationEmail } from "@/stores/actions/account";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";

const Credentials = lazy(async () => ({ default: (await import("./AccountCredentials")).AccountCredentialsHost }));

export function VerificationDialog({ action, onClose }: { action: "claim" | "email" | "phone"; onClose(): void }) {
  return <Suspense fallback={null}><Credentials action={action} onClose={onClose} /></Suspense>;
}

export function ResendVerification({ userId, email, compact, onChangeEmail }: {
  userId: string; email: string; compact?: boolean; onChangeEmail?(): void;
}) {
  const [status, setStatus] = useState<"pending" | "sent" | "error">();
  const hidden = useStreamerMode(hidePersonalInformation);
  const close = () => setStatus(undefined);
  async function send() {
    setStatus("pending");
    try {
      await resendVerificationEmail(userId);
      setStatus("sent");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") close();
      else setStatus("error");
    }
  }
  return <>
    {onChangeEmail ? <button className="notice_button wc-focus-ring" disabled={status === "pending"} aria-busy={status === "pending"}
      onClick={send}>{t("WnX4J2")}</button> : <Button size={compact ? "small" : "medium"} variant={compact ? "secondary" : undefined}
      disabled={status === "pending"} submitting={status === "pending"} onClick={send}>{t("lm1UKt")}</Button>}
    {(status === "sent" || status === "error") && <Modal size="small" onClose={close}
      title={t(status === "sent" ? "LykQYk" : "VbTh0E")}
      subtitle={status === "sent" ? tx("azKEPy", { email: hidden ? t("FDIKss") : maskContact("email", email) }) : t("XcrQN5")}
      footer={<>
        {status === "sent" && onChangeEmail && <Button variant="secondary" onClick={() => { close(); onChangeEmail(); }}>{t("Vm8akB")}</Button>}
        <Button autoFocus onClick={close}>{t("BddRzS")}</Button>
      </>} />}
  </>;
}
