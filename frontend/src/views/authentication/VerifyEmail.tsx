import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Button, Text, TextInput } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx } from "@/i18n";
import { DiscordService, proxied } from "@/platform/native";
import { createAccountCredentialsSession, credentialFieldError, type AccountCredentialsSession } from "@/stores/accountCredentials";
import { responseInSession } from "@/stores/actions/messages";
import type { CurrentUser } from "@/discord/types";
import "./verification.css";

const graphic = "https://cdn.discordapp.com/assets/content/88cde2b0ab4c8015cee8fdb8732b85b01df4fc78a75b3aa5e621539ea94b1803.svg";

export function VerifyEmail({ user, canChange, onClose }: { user: CurrentUser; canChange: boolean; onClose: () => void }) {
  const [editing, setEditing] = useState(!user.email);
  const [resent, setResent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const session = useRef<AccountCredentialsSession | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { clearTimeout(timer.current); session.current?.close(); }, []);

  async function resend() {
    setError(undefined);
    try {
      await responseInSession(DiscordService.resendVerificationEmail(user.id));
      if (resent) return;
      setResent(true);
      timer.current = setTimeout(onClose, 3000);
    } catch (reason) { setError(reason); }
  }
  function change() {
    clearTimeout(timer.current);
    setResent(false);
    setError(undefined);
    setEditing(true);
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !email || !password) return;
    const flow = createAccountCredentialsSession(user.id);
    session.current = flow;
    setBusy(true);
    setError(undefined);
    try {
      await flow.claim(email, password);
      setPassword("");
      setEditing(false);
    } catch (reason) { setError(reason); }
    finally { flow.close(); setBusy(false); }
  }
  const fields = { email: credentialFieldError(error, "email"), password: credentialFieldError(error, "password") };
  const notice = error == null || fields.email || fields.password ? undefined
    : t(credentialFieldError(error, "username") ? "TGg/2k" : "R0RpRX");
  const subtitle = editing ? t("KW5DEh") : resent && user.email ? tx("JqLgQL", { email: user.email }) : t("tSXg8O");
  return <IllustratedModal title={t("1MPz27")} subtitle={subtitle} graphic={proxied(graphic)} onClose={onClose} footer={editing
    ? <Button type="submit" form="verify-email" fullWidth submitting={busy} disabled={busy || !email || !password}>{t("v740sh")}</Button>
    : <>
      <Button variant="secondary" fullWidth onClick={() => void resend()}>{t("WnX4J2")}</Button>
      {canChange && <Button fullWidth onClick={change}>{t("Vm8akB")}</Button>}
    </>}>
    {editing && <form id="verify-email" className="verifyEmailForm" noValidate onSubmit={(event) => void submit(event)}>
      <TextInput label={t("dI4d4S")} type="email" autoFocus autoComplete="email" value={email} onChange={setEmail} disabled={busy} error={fields.email} />
      <TextInput label={t("CIGa+7")} type="password" revealable autoComplete="current-password" value={password} onChange={setPassword} disabled={busy} error={fields.password} />
    </form>}
    {notice && <Text color="text-feedback-critical" role="alert">{notice}</Text>}
  </IllustratedModal>;
}
