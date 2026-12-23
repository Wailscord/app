import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Modal, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AppService } from "@/platform/native";
import { createAccountCredentialsSession, credentialFieldError, type AccountCredentialsSession } from "@/stores/accountCredentials";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getCurrentUserId } from "@/stores/user";
import { birthdayValue, type Birthday } from "@/views/familyCenter/birthday";
import { useMountedFamilyPanel } from "@/views/familyCenter/shared";
import { BirthdayFields } from "./BirthdayFields";

const helpURL = "https://support.discord.com/hc/articles/360040724612";

interface BirthdayModalProps {
  title: string;
  subtitle: ReactNode;
  graphic?: string;
  className?: string;
  onClose: () => void;
  onSubmitted: () => void;
}

export function BirthdayModal({ title, subtitle, graphic, className, onClose, onSubmitted }: BirthdayModalProps) {
  const [parts, setParts] = useState<Birthday>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const [underage, setUnderage] = useState<string>();
  const session = useRef<AccountCredentialsSession | null>(null);
  const submitButton = useRef<HTMLButtonElement>(null), mounted = useMountedFamilyPanel();
  useLayoutEffect(() => () => session.current?.close(), []);
  const birthday = birthdayValue(parts);
  const close = () => { if (mounted() && !session.current) onClose(); };
  async function submit() {
    const id = getCurrentUserId();
    if (!id || !birthday || session.current) return;
    if (!confirm && birthday.age < 18) { setConfirm(true); return; }
    const flow = createAccountCredentialsSession(id);
    session.current = flow;
    setBusy(true);
    setError(undefined);
    try {
      await flow.submitBirthday(birthday.date);
      if (!mounted()) return;
      setParts({});
      showToast(t("susqq/"), { kind: "success" });
      onSubmitted();
    } catch (reason) {
      if (!mounted()) return;
      setConfirm(false);
      const message = credentialFieldError(reason, "date_of_birth");
      if (message != null) {
        setParts({});
        setUnderage(message || t("WqEH4D"));
      } else if (credentialFieldError(reason, "username")) setError(t("TGg/2k"));
      else if (!(reason instanceof DOMException && reason.name === "AbortError")) {
        setError(reason instanceof DiscordAPIError && reason.body.message || t("Wu8BK2"));
      }
    } finally {
      flow.close();
      session.current = null;
      if (mounted()) setBusy(false);
    }
  }
  async function backToLogin() {
    const id = getCurrentUserId();
    if (!id || busy) return;
    setBusy(true);
    try { await AppService.logout(id); }
    catch { if (mounted()) { setBusy(false); setError(t("Wu8BK2")); } }
  }
  if (underage) return <Modal className={className} title={t("NR/zrG")} subtitle={tx("3TZUIw", { underageMessage: underage, days: 30 })}
    size="small" dismissable={false} onClose={close} footer={<>
      <Button variant="secondary" onClick={() => void Browser.OpenURL(helpURL)}>{t("hvVgAZ")}</Button>
      <Button submitting={busy} onClick={backToLogin}>{t("szzQ6H")}</Button>
    </>}>{error && <Text role="alert" color="text-feedback-critical">{error}</Text>}</Modal>;
  const text = { title: confirm ? t("wumolR", { age: birthday?.age }) : title, subtitle: confirm ? t("n3QjDE", { helpURL }) : subtitle };
  const shared = {
    className, onClose: close, onClosing: () => busy ? false : undefined,
    footer: <>
      <Button variant="secondary" disabled={busy} onClick={confirm ? () => setConfirm(false) : close}>{t(confirm ? "cfYCrb" : "1MrpWO")}</Button>
      <Button ref={submitButton} disabled={!birthday} submitting={busy} onClick={submit}>{t(confirm ? "6tahin" : "uBFuok")}</Button>
    </>,
    children: !confirm && <BirthdayFields autoFocus value={parts} change={(value) => { setError(undefined); setParts(value); }} disabled={busy}
      error={birthday === null ? t("udnqh6") : error} complete={() => submitButton.current?.focus()} />,
  };
  return graphic ? <IllustratedModal {...text} {...shared} graphic={graphic} /> : <Modal {...text} {...shared} size={confirm ? "small" : "medium"} />;
}
