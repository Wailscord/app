import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Anchor, Button, ButtonGroup, Clickable, Heading, Text, TextInput } from "@/components/common";
import { ChevronSmallRightIcon, LinkExternalSmallIcon, XLargeIcon } from "@/icons";
import { errorText } from "@/platform/native";
import { t, tx, type MessageKey } from "@/i18n";
import "./mfa.css";

const METHOD_LABEL: Record<string, MessageKey> = {
  totp: "nXKmyf", sms: "ZbVwZW", password: "8F6hKS", backup: "vhSRKf", webauthn: "gTH4Dp",
};
const FORM: Record<string, { label: MessageKey; placeholder?: MessageKey; length?: number; type?: string; autoComplete?: string }> = {
  totp: { label: "HZPBOd", placeholder: "tARzgo", length: 6, autoComplete: "one-time-code" },
  sms: { label: "HZPBOd", placeholder: "tARzgo", length: 6, autoComplete: "one-time-code" },
  backup: { label: "C/ZAw/", placeholder: "fZSi1D", length: 8 },
  password: { label: "CIGa+7", type: "password", autoComplete: "current-password" },
};

export interface MFAFormProps {
  methods: string[];
  stepUp?: boolean;
  verify: (method: string, data: string) => Promise<void>;
  sendSMS: () => Promise<string | void>;
  cancel: () => Promise<void> | void;
  signal?: AbortSignal;
  hidePhone?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

function verificationError(error: unknown): string | undefined {
  if (error instanceof DOMException && error.name === "AbortError") return;
  if (typeof error === "object" && error !== null && "body" in error) {
    const body = error.body;
    if (typeof body === "object" && body !== null && "message" in body && typeof body.message === "string") return body.message;
  }
  return errorText(error);
}

function BackupWarning({ onSwitch, onConfirm }: { onSwitch?: () => void; onConfirm: () => void }) {
  const [seconds, setSeconds] = useState(10);
  useEffect(() => {
    if (seconds === 0) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  return <>
    <div className="mfaContent mfaWarning">
      <Text>{tx("Nixbli")}</Text>
      <Text tabularNumbers role="timer">{seconds > 0 ? tx("tsWkAE", { countdown: seconds }) : t("GK/Qfd")}</Text>
    </div>
    <ButtonGroup fullWidth className="mfaFooter">
      {onSwitch && <Button variant="secondary" onClick={onSwitch}>{t("Tot4EC")}</Button>}
      <Button disabled={seconds > 0} submitting={seconds > 0} onClick={onConfirm}>{t("oyjspn")}</Button>
    </ButtonGroup>
  </>;
}

function CodeForm({ method, verify, sendSMS, signal, onSwitch, busy, setBusy, hidePhone }: Pick<MFAFormProps, "verify" | "signal"> & {
  method: string;
  sendSMS: (resend: boolean) => Promise<string | void>;
  onSwitch?: () => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  hidePhone: boolean;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [smsSent, setSmsSent] = useState(false);
  const [phone, setPhone] = useState<string>();
  const active = useRef(true);
  const submitting = useRef(false);
  const sendingRef = useRef(false);
  const form = FORM[method];
  const ready = method === "backup" ? code.length >= 8 : form.length == null ? code.length > 0 : code.length === form.length;
  useEffect(() => {
    active.current = true;
    const clear = () => { setCode(""); setError(undefined); setPhone(undefined); };
    signal?.addEventListener("abort", clear, { once: true });
    return () => { active.current = false; signal?.removeEventListener("abort", clear); };
  }, [signal]);
  const send = async (resend: boolean) => {
    if (signal?.aborted || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSmsSent(false);
    setPhone(undefined);
    setError(undefined);
    try {
      const maskedPhone = await sendSMS(resend);
      if (!active.current || signal?.aborted) return;
      const suffix = maskedPhone && /^.+(\d{4})$/.exec(maskedPhone)?.[1];
      setPhone(suffix ? `**** ${suffix}` : undefined);
      setSmsSent(true);
    } catch (err) {
      if (active.current && !signal?.aborted) setError(verificationError(err));
    } finally {
      sendingRef.current = false;
      if (active.current && !signal?.aborted) setSending(false);
    }
  };
  useEffect(() => {
    if (method !== "sms") return;
    let mounted = true;
    queueMicrotask(() => { if (mounted) void send(false); });
    return () => { mounted = false; };
  }, [method]);
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready || submitting.current || sendingRef.current || signal?.aborted) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await verify(method, method === "backup" ? code.replaceAll("-", "") : code);
      if (active.current) setCode("");
    } catch (err) {
      if (active.current && !signal?.aborted) setError(verificationError(err));
    } finally {
      submitting.current = false;
      if (active.current && !signal?.aborted) setBusy(false);
    }
  };
  return <form onSubmit={(event) => void submit(event)}>
    <div className="mfaContent">
      {method === "sms" && (sending || smsSent) && <Heading variant="heading-lg/semibold" role="status" className="mfaSmsNotice">
        {sending ? t("LQdCQE") : phone && !hidePhone ? tx("8r6h7+", { phoneNumber: phone }) : t("4qMI6A")}
      </Heading>}
      <div className={method === "sms" ? "mfaSMSField" : undefined}>
        <TextInput label={t(form.label)} placeholder={form.placeholder && t(form.placeholder)} type={form.type} revealable={method === "password"}
          value={code} onChange={(value) => { setCode(value); setError(undefined); }} minLength={form.length}
          maxLength={method === "sms" ? 10 : method === "backup" ? 11 : form.length} autoComplete={form.autoComplete}
          spellCheck={false} disabled={busy || signal?.aborted} autoFocus />
        {method === "sms" && <Button variant="secondary" submitting={sending} disabled={busy} onClick={() => void send(true)}>{t("ZF29L6")}</Button>}
      </div>
      {error != null && <Text className="mfaError" variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
    <ButtonGroup fullWidth className="mfaFooter">
      {onSwitch && <Button variant="secondary" disabled={busy || sending} onClick={onSwitch}>{t("Tot4EC")}</Button>}
      <Button type="submit" disabled={!ready || sending || signal?.aborted} submitting={busy}>{t("cY+Oob")}</Button>
    </ButtonGroup>
  </form>;
}

export function MFAForm({ methods, verify, sendSMS, cancel, signal, hidePhone = false, stepUp = false, onBusyChange }: MFAFormProps) {
  const [busy, setBusy] = useState(false);
  const setVerifying = (value: boolean) => {
    setBusy(value);
    onBusyChange?.(value);
  };
  const usable = methods.filter((method) => Object.hasOwn(METHOD_LABEL, method));
  const [method, setMethod] = useState<string | null>(usable[0] ?? null);
  const [cancelError, setCancelError] = useState<string>();
  const [cancelling, setCancelling] = useState(false);
  const [aborted, setAborted] = useState(signal?.aborted ?? false);
  const delivery = useRef<Promise<string | void> | null>(null);
  const requestSMS = (resend: boolean) => {
    if (resend || !delivery.current) delivery.current = sendSMS();
    return delivery.current;
  };
  useEffect(() => {
    const abort = () => { delivery.current = null; setAborted(true); setMethod(null); setCancelError(undefined); };
    signal?.addEventListener("abort", abort, { once: true });
    return () => signal?.removeEventListener("abort", abort);
  }, [signal]);
  const switchMethod = usable.length > 1 ? () => setMethod(null) : undefined;
  const back = async () => {
    if (busy || cancelling) return;
    setCancelling(true);
    setMethod(null);
    setCancelError(undefined);
    try { await cancel(); }
    catch (err) { if (!signal?.aborted) setCancelError(verificationError(err)); }
    finally { if (!signal?.aborted) setCancelling(false); }
  };
  if (aborted) return null;
  return <div className="mfaStep">
    {(!stepUp || method == null || method === "backup") && <div className="mfaHeader">
      {!stepUp && <>
        <Heading variant="heading-xl/semibold" color="text-strong">{t("saHocI")}</Heading>
        <Button className="mfaClose" variant="icon-only" size="small" icon={XLargeIcon} aria-label={t("1MrpWO")} disabled={busy || cancelling} onClick={() => void back()} />
      </>}
      {(method == null || method === "backup") && <Heading variant="heading-lg/semibold" color="text-strong">{method === "backup" ? t("c5J7O0") : t("XQaT+8")}</Heading>}
    </div>}
    {method == null ? <div className="mfaContent">{usable.map((entry) => <Clickable key={entry} className="mfaListItem" disabled={cancelling} onClick={() => setMethod(entry)}>
      <Text variant="body-md/semibold" color="text-strong">{t(METHOD_LABEL[entry])}</Text>
      <ChevronSmallRightIcon size="custom" width={20} height={20} color="currentColor" className="mfaListItemArrow" />
    </Clickable>)}</div> : method === "backup" ? <BackupWarning onSwitch={switchMethod} onConfirm={() => setMethod("backup_ack")} /> : method === "webauthn" ? <>
      <div className="mfaContent mfaPasskey">
        <Heading variant="heading-lg/semibold">{t("gTH4Dp")}</Heading>
        <Text>{stepUp
          ? "Passkeys work on discord.com. To use one, start this action again in your browser. This request stays in Wailscord."
          : "A passkey signs you in to Discord in your browser only. It won't sign you in to Wailscord."}</Text>
        <Anchor href={stepUp ? "https://discord.com/app" : "https://discord.com/login"}>{t("q5jLJB")} <LinkExternalSmallIcon size="xs" /></Anchor>
      </div>
      {switchMethod && <ButtonGroup fullWidth className="mfaFooter"><Button variant="secondary" onClick={switchMethod}>{t("Tot4EC")}</Button></ButtonGroup>}
    </> : <CodeForm key={method} method={method === "backup_ack" ? "backup" : method} verify={verify} sendSMS={requestSMS} signal={signal} onSwitch={switchMethod} busy={busy} setBusy={setVerifying} hidePhone={hidePhone} />}
    {cancelError && <Text className="mfaError" color="text-feedback-critical" role="alert">{cancelError}</Text>}
  </div>;
}
