import { useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { Button, Heading, Modal, Text, TextInput } from "@/components/common";
import { t, tx, type TagHandler } from "@/i18n";
import { AppService, errorText } from "@/platform/native";
import type { LoginResult } from "@/platform/types";
import { assetURL } from "@/utils/cdn";
import { useChallenge } from "./challenge";
import { MFA } from "./MFA";
import type { LoginPrompt } from ".";

export function inlineLink(onClick: () => void, disabled = false): TagHandler {
  return (children, key) => <button key={key} type="button" className="authInlineLink" disabled={disabled} onClick={onClick}>{children}</button>;
}

export type Instructions = { kind: "link" } | { kind: "email"; login: string };

export function InstructionsSent({ sent, onClose }: { sent: Instructions; onClose: () => void }) {
  const link = sent.kind === "link";
  return <Modal size="small" title={t(link ? "6Ecyts" : "f5Pi7A")} subtitle={link ? t("iAcrqV") : tx("6u5hQ9", { email: sent.login })} onClose={onClose}
    footer={<Button fullWidth autoFocus onClick={onClose}>{t("BddRzS")}</Button>} />;
}

export function blockedText(status: "disabled" | "deletion") {
  return status === "disabled" ? { title: t("j3rC+U"), subtitle: t("6eNTWe") } : { title: t("ZFWofo"), subtitle: t("pCBti+") };
}

interface BlockedProps {
  status: "disabled" | "deletion";
  busy: boolean;
  onRestore: () => void;
  onReturn: () => void;
}

export function BlockedAccount({ status, busy, onRestore, onReturn }: BlockedProps) {
  const { title, subtitle } = blockedText(status);
  return <div className="centeringWrapper">
    <Heading variant="heading-xl/semibold" color="text-strong" className="authTitle">{title}</Heading>
    <Text className="recoveryText">{subtitle}</Text>
    <Button fullWidth autoFocus disabled={busy} onClick={onReturn}>{t("JhDw5o")}</Button>
    <Text variant="body-sm/normal" color="text-muted" className="recoveryRestore">{tx("js2rr5", { $link: inlineLink(onRestore, busy) })}</Text>
  </div>;
}

export function CodeInput({ disabled, onSubmit }: { disabled: boolean; onSubmit: (code: string) => void }) {
  const [digits, setDigits] = useState<string[]>(() => Array(6).fill(""));
  const inputs = useRef<HTMLDivElement>(null);
  const focus = (index: number) => inputs.current?.querySelectorAll("input")[index]?.focus();
  function enter(index: number, text: string) {
    const next = [...digits];
    if (!text) next[index] = "";
    for (const [offset, digit] of [...text.replaceAll(/\D/g, "")].slice(0, next.length - index).entries()) next[index + offset] = digit;
    setDigits(next);
    const empty = next.indexOf("");
    if (empty === -1) onSubmit(next.join(""));
    else if (text) focus(empty);
  }
  return <div ref={inputs} className="codeInput" role="group" aria-label={t("8mZX6M")}>
    {digits.map((digit, index) => <input key={index} className="codeInputDigit" value={digit} disabled={disabled} inputMode="numeric" autoFocus={index === 0}
      autoComplete={index === 0 ? "one-time-code" : "off"} aria-label={`${t("8mZX6M")} ${index + 1}`} onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => enter(index, event.currentTarget.value)} onKeyDown={(event) => {
        if (event.key !== "Backspace" || index === 0 || digit) return;
        event.preventDefault();
        enter(index - 1, "");
        focus(index - 1);
      }} />)}
  </div>;
}

interface PhoneCodeProps {
  prompt?: LoginPrompt;
  phone: string;
  purpose: "authorize" | "reset";
  onVerified: (token: string) => void;
  onCancel?: () => void;
}

export function PhoneCode({ prompt, phone, purpose, onVerified, onCancel }: PhoneCodeProps) {
  const challenge = useChallenge(prompt);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  async function submit(code: string) {
    setBusy(true);
    setError("");
    try {
      const proof = await challenge.run((solution) => AppService.verifyLoginPhone(phone, code, purpose === "authorize", solution, prompt?.id));
      if (proof && !proof.error) { onVerified(proof.token ?? ""); return; }
      setError(proof?.error ?? "");
    } catch (reason) {
      if (prompt?.signal.aborted) return;
      setError(errorText(reason));
    }
    setBusy(false);
    setAttempt((n) => n + 1);
  }
  function resend() {
    AppService.resendLoginPhone(phone, prompt?.id).catch((reason) => { if (!prompt?.signal.aborted) setError(errorText(reason)); });
  }
  return <>
    {challenge.screen}
    <div className="centeringWrapper" hidden={!!challenge.screen}>
      <Heading variant="heading-xl/semibold" color="text-strong" className="authTitle">{t(purpose === "authorize" ? "w55Oco" : "+xqy3d")}</Heading>
      <Text className="phoneCodeText">{tx(purpose === "authorize" ? "CfRZBj" : "ef4uZ7", { $link: inlineLink(resend, busy) })}</Text>
      <CodeInput key={attempt} disabled={busy} onSubmit={(code) => void submit(code)} />
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" className="authError" role="alert">{error}</Text>}
      {onCancel && <Button className="phoneCodeCancel" fullWidth variant="secondary" disabled={busy} onClick={onCancel}>{t("ETE/oC")}</Button>}
    </div>
  </>;
}

interface ResetPasswordProps {
  prompt?: LoginPrompt;
  token: string;
  hidePhone: boolean;
  onResult: (result: LoginResult) => void;
  onCancel: () => void;
}

export function ResetPassword({ prompt, token, hidePhone, onResult, onCancel }: ResetPasswordProps) {
  const challenge = useChallenge(prompt);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mfa, setMFA] = useState<LoginResult["mfa"]>();
  if (mfa) return <MFA key={mfa.ticket} prompt={prompt} ticket={mfa.ticket} methods={mfa.methods} hidePhone={hidePhone}
    submit={(method, code, solution) => AppService.resetPassword({ token, password, ticket: mfa.ticket, method, code }, solution, prompt?.id)}
    onResult={onResult} onBack={() => setMFA(undefined)} />;
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!password) { setError(t("R98xD5")); return; }
    setBusy(true);
    setError("");
    try {
      const result = await challenge.run((solution) => AppService.resetPassword({ token, password }, solution, prompt?.id));
      if (result?.mfa) setMFA(result.mfa);
      else if (result?.done || result?.status) { onResult(result); return; }
      else if (result) setError(result.fieldErrors?.password ?? result.error ?? Object.values(result.fieldErrors ?? {}).at(0) ?? "");
    } catch (reason) {
      if (prompt?.signal.aborted) return;
      setError(errorText(reason));
    }
    setBusy(false);
  }
  const image: ReactNode = <img className="resetPasswordImage" alt="" src={assetURL(error ? "d011b96a0131b4ba.svg" : "e61405de377a632d.svg")} />;
  return <>
    {challenge.screen}
    <form className="centeringWrapper" hidden={!!challenge.screen} noValidate onSubmit={(event) => void submit(event)}>
      {image}
      <Heading variant="heading-xl/semibold" color="text-strong" className="authTitle">{t("1LV6Kq")}</Heading>
      <div className="authBlock">
        <div className="authField"><TextInput label={t("8dM4FO")} name="password" type="password" revealable required autoFocus autoComplete="new-password" disabled={busy}
          value={password} onChange={setPassword} error={error} /></div>
        <div className="resetPasswordActions">
          <Button type="submit" fullWidth submitting={busy} disabled={busy}>{t("FRep5/")}</Button>
          <Button variant="secondary" fullWidth disabled={busy} onClick={onCancel}>{t("ETE/oC")}</Button>
        </div>
      </div>
    </form>
  </>;
}
