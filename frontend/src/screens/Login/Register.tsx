import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Browser } from "@wailsio/runtime";
import { Anchor, Button, Checkbox, Heading, Text, TextButton, TextInput, Tooltip, cx } from "@/components/common";
import { ChevronSmallLeftIcon, LinkExternalSmallIcon } from "@/icons";
import { t, tx, type TagHandler } from "@/i18n";
import { AppService, errorText } from "@/platform/native";
import type { LoginResult } from "@/platform/types";
import { BirthdayFields } from "@/views/authentication/BirthdayFields";
import { birthdayValue, type Birthday } from "@/views/familyCenter/birthday";
import type { Invite } from "@/stores/actions/guilds";
import { refreshed } from "@/stores/copyRefresh";
import { useChallenge } from "./challenge";
import { InviteHeader, InvitePresenter } from "./InviteHeader";
import { GiftHeader, type Launch } from "./LaunchLink";
import type { RegistrationRules } from "./registrationOptions";
import { suggestUsername, useUsernameHint } from "./username";

const links = { termsURL: "https://discord.com/terms", privacyURL: "https://discord.com/privacy" };
const ageHelpURL = "https://support.discord.com/hc/articles/360040724612";
const underageLock = 2 * 60 * 60_000;
let underageUntil = 0;

const externalLink: TagHandler = (children, key, href) => <Anchor key={key} href={href}>{children}</Anchor>;
type Field = "email" | "global_name" | "username" | "password" | "date_of_birth";

function Reveal({ show, children }: { show: boolean; children: React.ReactNode }) {
  return <div className="authHint" data-show={show || undefined}><div>{children}</div></div>;
}

function Underage({ minimumAge }: { minimumAge: number | null }) {
  const underageMessage = minimumAge == null ? t("r2AEw1") : t("Sn7icL", { minAge: minimumAge });
  return <div className="underageGate">
    <Heading variant="heading-xl/semibold" color="text-strong" className="authTitle">{t("nCB6Ga")}</Heading>
    <Text className="underageText">{t("KQgoxG", { underageMessage })}</Text>
    <Button icon={LinkExternalSmallIcon} iconPosition="end" onClick={() => void Browser.OpenURL(ageHelpURL)}>{t("hvVgAZ")}</Button>
  </div>;
}

interface UsernameProps {
  value: string;
  globalName: string;
  error?: string;
  onChange: (username: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

function UsernameInput({ value, globalName, error, onChange, inputRef }: UsernameProps) {
  const [focused, setFocused] = useState(false);
  const [suggestion, setSuggestion] = useState<{ source: string; username: string }>();
  const hint = useUsernameHint(value);
  async function suggest() {
    if (!globalName || suggestion?.source === globalName) return;
    setSuggestion(undefined);
    const username = await suggestUsername(globalName);
    if (username) setSuggestion({ source: globalName, username });
  }
  const accept: TagHandler = (children, key) => <button key={key} type="button" className="authInlineLink" onMouseDown={(event) => event.preventDefault()} onClick={() => {
    inputRef.current?.focus();
    if (suggestion) onChange(suggestion.username);
  }}>{children}</button>;
  let content = <Text variant="body-sm/normal">{t("z7c4bP")}</Text>;
  if (value && (hint?.kind === "error" || hint?.kind === "available")) {
    content = <Text variant="body-sm/normal" color={hint.kind === "error" ? "text-feedback-critical" : "text-feedback-positive"} role="status">{hint.message}</Text>;
  } else if (!value && globalName && suggestion) {
    content = <Text variant="body-sm/normal">{tx("nDGqqq", { suggestion: suggestion.username, $link: accept })}</Text>;
  }
  return <div onFocus={() => { setFocused(true); void suggest(); }} onBlur={() => setFocused(false)}>
    <TextInput label={t("TWzdWj")} name="username" required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
      inputRef={inputRef} value={value} onChange={(text) => onChange(text.toLocaleLowerCase())} error={error} />
    <Reveal show={focused || (value !== "" && hint?.kind === "error")}>{content}</Reveal>
  </div>;
}

function fieldText(message: string | undefined) {
  return message?.replace(/\.$/, "").trim();
}

interface RegistrationSource {
  invite?: string;
  gift?: string;
}

function useRegistration(rules: RegistrationRules, initialEmail: string, onResult: (result: LoginResult) => void, { invite, gift }: RegistrationSource) {
  const challenge = useChallenge();
  const [form, setForm] = useState({ email: initialEmail, global_name: "", username: "", password: "" });
  const [birthday, setBirthday] = useState<Birthday>({});
  const [consent, setConsent] = useState<boolean>();
  const [promotion, setPromotion] = useState<boolean>();
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [underage, setUnderage] = useState(underageUntil > Date.now());
  const mounted = useRef(true);
  const unlock = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(unlock.current); };
  }, []);
  const consented = consent ?? rules.consentRequired === false;
  const promoted = promotion ?? rules.promotionalEmail.preChecked;
  const born = birthdayValue(birthday);

  function change(field: Exclude<Field, "date_of_birth">, value: string) {
    setForm((form) => ({ ...form, [field]: value }));
    setErrors((errors) => ({ ...errors, [field]: value || field === "global_name" && !invite ? undefined : t("EkokLy") }));
  }
  function reject(result: LoginResult) {
    const fields = result.fieldErrors ?? {};
    if (fields.date_of_birth != null) {
      underageUntil = Date.now() + underageLock;
      setUnderage(true);
      return;
    }
    const texts = Object.entries(fields).map(([field, text]) => [field, fieldText(text)]);
    setErrors(Object.fromEntries(texts));
    if (texts.length) return;
    setMessage(result.error ?? "");
    if (result.retryAfter) {
      setLocked(true);
      clearTimeout(unlock.current);
      unlock.current = setTimeout(() => setLocked(false), result.retryAfter * 1000);
    }
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || locked || rules.consentRequired == null || !consented) return;
    const missing: typeof errors = {};
    for (const field of invite ? ["global_name"] as const : ["email", "username", "password"] as const) if (!form[field]) missing[field] = t("EkokLy");
    if (!born) missing.date_of_birth = born === null ? t("udnqh6") : t("EkokLy");
    if (Object.keys(missing).length || !born) { setErrors((errors) => ({ ...errors, ...missing })); return; }
    setBusy(true);
    setErrors({});
    setMessage("");
    try {
      const result = await challenge.run((solution) => AppService.register({
        email: form.email, globalName: form.global_name, username: form.username, password: form.password,
        birthday: born.date, consent: consented, promotionalEmail: rules.promotionalEmail.required && !invite ? promoted : undefined, invite, gift,
      }, solution));
      if (!result || !mounted.current) return;
      if (result.done || result.mfa) onResult(result);
      else reject(result);
    } catch (error) {
      if (mounted.current) setMessage(errorText(error));
    } finally { if (mounted.current) setBusy(false); }
  }
  function changeBirthday(value: Birthday) {
    setBirthday(value);
    setErrors((errors) => ({ ...errors, date_of_birth: birthdayValue(value) === null ? t("udnqh6") : undefined }));
  }
  return { challenge, form, change, birthday, changeBirthday, consented, setConsent, promoted, setPromotion, errors, message, busy, locked, underage, submit };
}

interface RegisterProps {
  rules: RegistrationRules;
  initialEmail: string;
  onBack?: () => void;
  onLogin: (email: string) => void;
  invite: Invite | null;
  gift?: Extract<Launch, { kind: "gift" }>["gift"];
  onResult: (result: LoginResult) => void;
}

type Model = ReturnType<typeof useRegistration>;

function Agreement({ rules, model, onLogin }: { rules: RegistrationRules; model: Model; onLogin: () => void }) {
  const { busy } = model, ready = rules.consentRequired != null && model.consented;
  const button = <Button type="submit" fullWidth submitting={busy} disabled={model.locked || !ready}>{t("825cFy")}</Button>;
  return <>
    {rules.consentRequired ? <Checkbox labelType="secondary" checked={model.consented} onChange={model.setConsent} className="authCheckbox">
      {tx("qMDAP0", { ...links, $link: externalLink })}</Checkbox>
      : <Text variant="body-sm/normal" color="text-subtle" className="authTerms">{tx("KI+BSb", { ...links, $link: externalLink })}</Text>}
    <div className="registerSubmit">{rules.consentRequired && !model.consented ? <Tooltip text={t("AY4IVA")} labelChild={false}><div>{button}</div></Tooltip> : button}</div>
    {model.message && <Text variant="body-xs/normal" color="text-feedback-critical" className="registerError" role="alert">{model.message}</Text>}
    <div className="registerLogin"><TextButton textVariant="body-sm/normal" disabled={busy} onClick={onLogin}>{t("1lWxux")}</TextButton></div>
  </>;
}

export function InviteRegister({ rules, launch: { invite, code }, onLogin, onResult }: Pick<RegisterProps, "rules" | "onResult"> & {
  launch: Extract<Launch, { kind: "invite" }>; onLogin: () => void;
}) {
  const model = useRegistration(rules, "", onResult, { invite: code });
  if (model.underage) return <Underage minimumAge={rules.minimumAge} />;
  const event = invite.guild_scheduled_event != null;
  return <>
    {model.challenge.screen}
    <form hidden={!!model.challenge.screen} className={cx("registerForm", event ? "eventRegister" : "inviteRegister")} noValidate onSubmit={(event) => void model.submit(event)}>
      <InviteHeader invite={invite} register />
      <div className="authBlock">
        <div className="authField"><TextInput label={t(refreshed("9AjdkD", "rbfW2g"))} name="global_name" autoComplete="off" autoFocus maxLength={32}
          placeholder={t("09Q8yp")} helperText={t("330TCc")} value={model.form.global_name} onChange={(value) => model.change("global_name", value)} error={model.errors.global_name ?? model.errors.username} /></div>
        <div className="authField"><BirthdayFields value={model.birthday} change={model.changeBirthday} error={model.errors.date_of_birth} /></div>
        <Agreement rules={rules} model={model} onLogin={onLogin} />
      </div>
    </form>
    {event && invite.guild && <InvitePresenter invite={invite} />}
  </>;
}

export function Register({ rules, initialEmail, onBack, onLogin, onResult, invite, gift }: RegisterProps) {
  const model = useRegistration(rules, initialEmail, onResult, { gift: gift?.skuId });
  const { form, errors, change, busy } = model;
  const email = useRef<HTMLInputElement>(null), displayName = useRef<HTMLInputElement>(null);
  const username = useRef<HTMLInputElement>(null), password = useRef<HTMLInputElement>(null);
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    if (document.activeElement instanceof HTMLInputElement) return;
    const field = errors.email ? email : errors.username ? username : errors.global_name ? displayName : errors.password ? password : undefined;
    field?.current?.focus();
  }, [errors]);
  if (model.underage) return <Underage minimumAge={rules.minimumAge} />;
  return <>
    {model.challenge.screen}
    <form hidden={!!model.challenge.screen} className="registerForm" noValidate onSubmit={(event) => void model.submit(event)}>
      {onBack && <div className="goBackButton"><Button variant="secondary" icon={ChevronSmallLeftIcon} disabled={busy} onClick={() => onLogin(form.email)}>{t("1MrpWO")}</Button></div>}
      {gift ? <GiftHeader gift={gift} /> : invite ? <InviteHeader invite={invite} register /> :
        <Heading variant="heading-xl/semibold" level={1} color="text-strong" className="authTitle">{t("wC4TlR")}</Heading>}
      <div className="authBlock">
        <div className="authField"><TextInput label={t("dI4d4S")} name="email" type="email" autoComplete="username" required autoFocus inputRef={email}
          value={form.email} onChange={(value) => change("email", value)} error={errors.email} /></div>
        <div className="authField" onFocus={() => setNaming(true)} onBlur={() => setNaming(false)}>
          <TextInput label={t(refreshed("9AjdkD", "rbfW2g"))} name="global_name" autoComplete="off" maxLength={32} inputRef={displayName}
            value={form.global_name} onChange={(value) => change("global_name", value)} error={errors.global_name} />
          <Reveal show={naming}><Text variant="body-sm/normal">{t("330TCc")}</Text></Reveal>
        </div>
        <div className="authField"><UsernameInput value={form.username} globalName={form.global_name} inputRef={username}
          onChange={(value) => change("username", value)} error={errors.username} /></div>
        <div className="authField"><TextInput label={t("CIGa+7")} name="password" type="password" revealable required autoComplete="new-password" inputRef={password}
          value={form.password} onChange={(value) => change("password", value)} error={errors.password} /></div>
        <div className="authField"><BirthdayFields required value={model.birthday} change={model.changeBirthday} error={errors.date_of_birth} /></div>
        {rules.promotionalEmail.required && <Checkbox labelType="secondary" checked={model.promoted} onChange={model.setPromotion} className="authCheckbox">
          {t(rules.trackingCopy ? "LSoXK5" : "0p3R0+")}</Checkbox>}
        <Agreement rules={rules} model={model} onLogin={() => onLogin(form.email)} />
      </div>
    </form>
  </>;
}
