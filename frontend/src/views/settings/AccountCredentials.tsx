import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Modal, RadioGroup, Select, Text, TextButton, TextInput } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { ModalSize } from "@/components/common/Modal";
import type { TextInputProps } from "@/components/common/TextInput";
import type { CurrentUser } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, useLocale } from "@/i18n";
import { MobilePhoneIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { maskContact } from "@/stores/actions/account";
import { DiscordAPIError } from "@/stores/actions/messages";
import { canEditAccountDiscriminator, createAccountCredentialsSession, credentialFieldError, type AccountCredentialsSession, type AccountCredentialAction, type AccountRemovalBlocker, type AccountRemovalConfirmation } from "@/stores/accountCredentials";
import { useLurkingStore } from "@/stores/lurking";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { CodeInput } from "./CodeInput";
import { IconDecoration } from "./ui";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import countryData from "./accountCredentialsCountries.json";
import "./accountCredentials.css";

export type { AccountCredentialAction, AccountRemovalConfirmation } from "@/stores/accountCredentials";
export interface AccountCredentialsHostProps {
  action: AccountCredentialAction | null;
  onClose(): void;
  onAccountRemoved?(confirmation: AccountRemovalConfirmation): void | Promise<void>;
  onPhoneVerified?(phone: string): void;
  passwordOutdated?: boolean;
}

type DialogProps = Omit<AccountCredentialsHostProps, "action"> & { action: AccountCredentialAction; user: CurrentUser };
type Step = "form" | "email-start" | "email-code" | "email-reason" | "email-warning" | "email-complete" | "phone-current" | "phone-code" | "phone-password" | "phone-remove" | "blocker" | "complete" | "removal-error";
type EmailReason = "employee" | "someone" | "new" | "other";
interface CredentialFields { username: string; discriminator: string; email: string; phone: string; code: string; password: string; newPassword: string; confirmation: string }
interface DialogState extends CredentialFields { step: Step; reason: EmailReason | null; blocker: AccountRemovalBlocker; busy: boolean; error?: unknown; attempt: number; available?: boolean }
interface CredentialController extends DialogProps {
  state: DialogState;
  hidden: boolean;
  patch(patch: Partial<DialogState>): void;
  session(): AccountCredentialsSession;
  close(): void;
  perform(task: () => Promise<void>): Promise<void>;
}
interface DialogContent { title: string; subtitle?: ReactNode; graphic?: string; size?: ModalSize; noSubmit?: boolean; body: ReactNode; label?: string; disabled?: boolean; secondary?: ReactNode; done?: boolean }
const titles = { username: "m5or54", email: "p3280r", phone: "hY8QTR", claim: "uQShv/", password: "geta79", disable: "goXv9g", delete: "xca2ts" } as const;
const emailArt = assetURL("902087e396aa9987.svg"), claimArt = assetURL("4a3edc976e06f278.svg"), claimedArt = assetURL("535c99dc2f0346cb.svg");
const scamArt = proxied("https://cdn.discordapp.com/assets/content/971d3a140aa11a3830346a83266ea28b2f4e586e9b4f02eed4315538f6a9ebbe.svg");
const flag = (alpha2: string) => String.fromCodePoint(...Array.from(alpha2, (letter) => 127397 + letter.charCodeAt(0)));
const phoneCountries = countryData.flatMap((country) => country.codes.map((code) => ({ value: `${country.alpha2}-${code}`, alpha2: country.alpha2, name: country.name, code })));

export function AccountCredentialsHost({ action, onClose, ...callbacks }: AccountCredentialsHostProps) {
  const user = useCurrentUser();
  const generation = useLurkingStore((state) => state.generation);
  const hash = useUserStore((state) => state.authSession?.hash ?? "");
  const scope = `${user?.id ?? ""}:${generation}:${hash}`;
  const previous = useRef(scope);
  useEffect(() => {
    if (previous.current !== scope) {
      previous.current = scope;
      if (action) onClose();
    }
  }, [scope, action, onClose]);
  return action && user ? <AccountCredentialsDialog key={`${scope}:${action}`} action={action} user={user} onClose={onClose} {...callbacks} /> : null;
}

function useCredentialController(props: DialogProps): CredentialController {
  const { action, user, onClose } = props;
  const hidden = useStreamerMode(hidePersonalInformation);
  const [state, setState] = useState<DialogState>(() => ({
    step: action === "email" && user.verified ? "email-start" : action === "phone" && user.phone ? "phone-current" : "form",
    username: hidden ? "" : user.username, discriminator: hidden ? "" : user.discriminator, email: "", phone: "", code: "", password: "", newPassword: "", confirmation: "",
    reason: null, blocker: null, busy: false, attempt: 0,
  }));
  const ref = useRef<AccountCredentialsSession | null>(null);
  const alive = useRef(true);
  const pending = useRef(false);
  const patch = useCallback((patch: Partial<DialogState>) => { if (alive.current) setState((state) => ({ ...state, ...patch })); }, []);
  const session = useCallback(() => ref.current ??= createAccountCredentialsSession(user.id), [user.id]);
  const close = useCallback(() => {
    ref.current?.close(); alive.current = false;
    setState((state) => ({ ...state, password: "", newPassword: "", confirmation: "", code: "" }));
    onClose();
  }, [onClose]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; ref.current?.close(); ref.current = null; };
  }, []);
  useEffect(() => {
    if (hidden) patch({ username: "", discriminator: "" });
  }, [hidden, patch]);
  async function perform(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; patch({ error: undefined, busy: true });
    try { await task(); }
    catch (error) {
      if (!alive.current || error instanceof DOMException && error.name === "AbortError") return;
      patch({ error });
      if ((action === "disable" || action === "delete") && error instanceof DiscordAPIError && error.code !== 50018) patch({ step: "removal-error" });
      if (action === "email" && credentialFieldError(error, "email_token")) patch({ password: "", code: "", step: state.reason === "employee" || state.reason === "someone" ? "email-warning" : "email-reason" });
    } finally { pending.current = false; patch({ busy: false }); }
  }
  return { ...props, state, hidden, patch, session, close, perform };
}

function useCredentialLookups({ action, user, state, session, patch }: CredentialController) {
  const cancelLookup = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (action !== "delete" && action !== "disable") return;
    let current = true;
    patch({ busy: true });
    session().removalBlocker().then((blocker) => { if (current) patch({ blocker, ...(blocker ? { step: "blocker" } : {}) }); })
      .catch((error) => { if (current && !(error instanceof DOMException && error.name === "AbortError")) patch({ error }); })
      .finally(() => { if (current) patch({ busy: false }); });
    return () => { current = false; };
  }, [action, session, patch]);
  useEffect(() => {
    patch({ available: undefined });
    const username = state.username;
    if (action !== "username" || user.discriminator !== "0" || username === user.username || !/^[A-Za-z0-9_.]{2,32}$/.test(username) || username.includes("..")) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      session().checkUsername(username, controller.signal).then(
        (available) => { if (!controller.signal.aborted) patch({ available }); },
        () => { if (!controller.signal.aborted) patch({ available: undefined }); },
      );
    }, 800);
    const cancel = () => { clearTimeout(timer); controller.abort(); };
    cancelLookup.current = cancel;
    return () => { cancelLookup.current = null; cancel(); };
  }, [action, user.username, user.discriminator, state.username, session, patch]);
  return () => cancelLookup.current?.();
}

async function submitCredentials(model: CredentialController) {
  const { action, user, state: s, patch, session, close, onAccountRemoved, onPhoneVerified } = model;
  await model.perform(async () => {
    const flow = session();
    switch (s.step) {
      case "email-start": await flow.sendEmailCode(); patch({ step: "email-code" }); return;
      case "email-code": await flow.verifyEmailCode(s.code); patch({ code: "", step: "email-reason" }); return;
      case "email-reason": patch({ step: s.reason === "employee" || s.reason === "someone" ? "email-warning" : "form" }); return;
      case "email-warning": patch({ step: "form" }); return;
      case "phone-code": await flow.verifyPhone(s.code); patch({ code: "", step: "phone-password" }); return;
      case "phone-password": {
        const phone = await flow.finishPhone(s.password);
        patch({ password: "" });
        onPhoneVerified?.(phone);
        close();
        return;
      }
      case "phone-remove": await flow.removePhone(s.password); close(); return;
    }
    if (action === "username") await flow.changeUsername(s.username, s.password, canEditAccountDiscriminator(user) ? s.discriminator : undefined);
    else if (action === "claim") {
      const updated = await flow.claim(s.email, s.password);
      patch({ email: updated.email ?? "", password: "", step: "complete" }); return;
    } else if (action === "email") {
      const updated = await flow.changeEmail(s.email, s.password);
      patch({ email: updated.email ?? "", password: "", step: "email-complete" }); return;
    } else if (action === "phone") { await flow.beginPhone(s.phone); patch({ step: "phone-code" }); return; }
    else if (action === "password") {
      if (!s.newPassword) { patch({ error: t("/7/oPU") }); return; }
      if (s.newPassword !== s.confirmation) { patch({ error: t("IEKYZ/") }); return; }
      await flow.changePassword(s.password, s.newPassword);
    } else {
      const claimed = user.email != null || user.phone != null;
      const confirmed = await flow.removeAccount(action === "delete" || !claimed ? "delete" : "disable", claimed ? s.password : "");
      patch({ password: "" }); await onAccountRemoved?.(confirmed); close(); return;
    }
    close();
  });
}

function CredentialInput({ model, field, label, ...props }: { model: CredentialController; field: keyof CredentialFields; label: string } & Omit<TextInputProps, "value" | "onChange" | "label">) {
  const value = model.hidden && (field === "username" || field === "discriminator") && model.state[field] === model.user[field] ? "" : model.state[field];
  return <TextInput {...props} label={label} value={value} onChange={(value) => model.patch({ [field]: value })} disabled={model.state.busy || props.disabled} error={props.error ?? (model.hidden ? undefined : credentialFieldError(model.state.error, field))} />;
}
function PasswordInput({ model }: { model: CredentialController }) {
  const claim = model.action === "claim";
  return <CredentialInput model={model} field="password" label={t(claim ? "CIGa+7" : model.action === "password" ? "WBqMRQ" : "TmdnJ3")} type="password"
    autoComplete={claim ? "new-password" : "current-password"} revealable required />;
}

function PhoneNumberInput({ model }: { model: CredentialController }) {
  const locale = useLocale();
  const options = useMemo(() => {
    const names = new Intl.DisplayNames(locale, { type: "region" });
    return phoneCountries.map((country) => ({ value: country.value, label: `${flag(country.alpha2)} ${names.of(country.alpha2) ?? country.name}` }));
  }, [locale]);
  const [country, setCountry] = useState("US-+1");
  const [number, setNumber] = useState("");
  const code = phoneCountries.find((entry) => entry.value === country)?.code ?? "+1";
  return <div className="accountPhoneFields"><div className="accountPhoneCountry"><Text variant="body-sm/semibold">{t("k+bvrB")}</Text>
    <Select options={options} value={country} aria-label={t("k+bvrB")} disabled={model.state.busy} onChange={(country) => {
      setCountry(country);
      const code = phoneCountries.find((entry) => entry.value === country)?.code;
      if (code) model.patch({ phone: `${code}${number}` });
    }} /></div>
    <TextInput label={t("64bX0M")} type="tel" autoComplete="tel-national" prefix={code} autoFocus required value={number} disabled={model.state.busy}
      error={model.hidden ? undefined : credentialFieldError(model.state.error, "phone")} onChange={(number) => { setNumber(number); model.patch({ phone: `${code}${number}` }); }} />
  </div>;
}

function emailContent(model: CredentialController): DialogContent | null {
  const { state: s, user, hidden, patch, perform, session } = model;
  switch (s.step) {
    case "email-start": return { graphic: emailArt, title: t("uFxYq0"), label: t("rXV81H"), body: <Text variant="body-md/normal" className="accountCentered">{tx("oMFSgi", { oldEmail: hidden ? t("FDIKss") : maskContact("email", user.email ?? "") })}</Text> };
    case "email-code": return { graphic: emailArt, title: t("jMGc4J"), subtitle: t("SZJowy"), secondary: null, label: t("PDTjLN"), disabled: !s.code, body: <><CredentialInput model={model} field="code" label={t("8mZX6M")} autoFocus autoComplete="one-time-code" required />
      <TextButton textVariant="body-sm/normal" lineClamp={2} disabled={s.busy} onClick={() => void perform(async () => { await session().sendEmailCode(); showToast(t("84yeoz"), { kind: "success" }); })}>{t("K0NPQ6")}</TextButton></> };
    case "email-reason": return { graphic: emailArt, title: t("41NIIh"), label: t("3PatSz"), disabled: s.reason == null, body: <RadioGroup<EmailReason> value={s.reason} onChange={(reason) => patch({ reason })} disabled={s.busy} aria-label={t("41NIIh")} options={[
      { value: "employee", label: t("naBTFO") }, { value: "someone", label: t("LQ0RUP") }, { value: "new", label: t("oOqQjw") }, { value: "other", label: t("p38n1b") },
    ]} /> };
    case "email-warning": return { graphic: scamArt, title: t("hhR7gX"), label: t("rwTBFs"), body: <><Text variant="body-md/normal" className="accountCentered">{tx("rqWXUf", { hcArticle: "https://discord.com/safety/understanding-and-avoiding-common-scams" })}</Text><Text variant="body-md/normal" className="accountCentered">{t("3LW10C")}</Text></> };
    case "email-complete": case "complete": return { graphic: s.step === "email-complete" ? emailArt : claimedArt, title: t(s.step === "email-complete" ? "8O+nF7" : "LykQYk"), done: true, body: <><Text variant="body-md/normal" className="accountCentered">{tx(s.step === "email-complete" ? "Zvx0O3" : "JNWX7G", { email: hidden ? t("FDIKss") : maskContact("email", s.email) })}</Text>
      {s.step === "email-complete" && <><Text variant="body-sm/normal" className="accountCentered accountEmailHint">{t("yb7itQ")}</Text></>}
      {model.action === "claim" && <Text variant="body-md/normal" className="accountCentered">{t("eXqM2d")}</Text>}</> };
    default: return null;
  }
}

function phoneContent(model: CredentialController): DialogContent | null {
  const { state: s, user, hidden, patch, perform, session } = model;
  switch (s.step) {
    case "phone-current": return { title: t("CbdZR3"), size: "medium", body: <div className="accountPhoneCurrent"><IconDecoration icon={MobilePhoneIcon} /><Text variant="body-md/normal">{tx("BxZHPD", { phone: hidden ? t("FDIKss") : maskContact("phone", user.phone ?? "") })}</Text></div>,
      secondary: user.email != null ? <Button variant="critical-secondary" onClick={() => patch({ error: undefined, step: "phone-remove" })}>{t("N86XcP")}</Button> : null };
    case "phone-remove": return { title: t("3CTiKi"), label: t("N86XcP"), disabled: !s.password, body: <>{(user.flags ?? 0) & 16 ? <Text variant="body-md/normal">{t("jrhJyo")}</Text> : null}<PasswordInput model={model} /></> };
    case "phone-code": return { title: t("hDKkuo"), subtitle: t("4qMI6A"), noSubmit: true,
      secondary: <Button variant="secondary" submitting={s.busy} onClick={() => void perform(async () => { await session().beginPhone(s.phone); patch({ code: "", attempt: s.attempt + 1 }); })}>{t("5b60gi")}</Button>,
      body: <CodeInput key={s.attempt} disabled={s.busy} onSubmit={(code) => { patch({ code }); void submitCredentials({ ...model, state: { ...s, code } }); }} /> };
    case "phone-password": return { title: t("ZtCDc2"), disabled: !s.password, body: <PasswordInput model={model} /> };
    default: return null;
  }
}

function editContent(model: CredentialController): DialogContent {
  const { action, user, state: s, hidden, patch, passwordOutdated } = model;
  const title = t(titles[action]);
  if (s.step === "blocker") return { title: t(s.blocker === "teams" ? "Y++oNe" : "vJiTOL"), done: true, body: <Text variant="body-md/normal">{s.blocker === "teams" ? tx("alpAUm", { devPortalLink: "https://discord.com/developers/teams" }) : t("UyVVan")}</Text> };
  if (s.step === "removal-error") return { title: t("LX0nT8"), done: true, body: null };
  if (action === "username") {
    const unique = user.discriminator === "0", editable = canEditAccountDiscriminator(user);
    const localError = unique && s.username ? !/^[A-Za-z0-9_.]*$/.test(s.username) ? t("z7c4bP") : s.username.includes("..") ? t("C7G+gr") : s.username.length < 2 || s.username.length > 32 ? t("IpijXA", { minNum: 2, maxNum: 32 }) : undefined : undefined;
    return { title, subtitle: t("SLJvy0"), size: "medium", disabled: !s.username || !s.password, body: <><div className="accountUsernameFields"><CredentialInput model={model} field="username" label={t("TWzdWj")} autoComplete="off" autoFocus maxLength={32} required error={(hidden ? undefined : credentialFieldError(s.error, "username") ?? credentialFieldError(s.error, "discriminator")) ?? localError ?? (s.available === false ? t("mCrAUb") : undefined)} helperText={s.available === true ? t("PgfBSx") : unique ? t("z7c4bP") : undefined} />
      {!unique && <CredentialInput model={model} field="discriminator" label={t("ozumaN")} prefix="#" maxLength={4} disabled={!editable} />}</div>{editable && s.discriminator !== user.discriminator && <Text variant="body-xs/normal">{t("mConUX")}</Text>}<PasswordInput model={model} /></> };
  }
  if (action === "email" || action === "claim") return { title, graphic: action === "claim" ? claimArt : emailArt, subtitle: t(action === "claim" ? "gP/vPe" : "1k44EL"), disabled: !s.email || !s.password, label: action === "claim" ? t("fiNVin") : undefined,
    secondary: action === "claim" ? null : user.verified ? <Button variant="secondary" disabled={s.busy} onClick={() => patch({ error: undefined, step: s.reason === "employee" || s.reason === "someone" ? "email-warning" : "email-reason" })}>{t("13/7kX")}</Button> : undefined,
    body: <><CredentialInput model={model} field="email" label={t(action === "claim" ? "dI4d4S" : "w/qqKK")} type="email" autoFocus autoComplete="email" required /><PasswordInput model={model} /></> };
  if (action === "phone") return { title, subtitle: t("Vp9je2"), size: "medium", secondary: null, label: t("TXNS7S"), disabled: !s.phone, body: <><PhoneNumberInput model={model} /><Text variant="body-sm/normal">{tx("3BTmqX")}</Text></> };
  if (action === "password") return { title, subtitle: t(passwordOutdated ? "37iHbZ" : "iOurYj"), size: "medium", disabled: !s.password, body: <><PasswordInput model={model} /><CredentialInput model={model} field="newPassword" label={t("8dM4FO")} type="password" autoComplete="new-password" revealable required /><CredentialInput model={model} field="confirmation" label={t("iQG2KC")} type="password" autoComplete="new-password" revealable required /></> };
  const claimed = user.email != null || user.phone != null, deleting = action === "delete" || !claimed;
  return { title: t(deleting ? "xca2ts" : "goXv9g"), label: t(deleting ? "8lQ2rR" : "jf5GGb"), disabled: claimed && !s.password, body: <><Text variant="body-md/normal">{t(deleting ? "FB4H1D" : "gk7h32")}</Text>{claimed && <PasswordInput model={model} />}</> };
}

function AccountCredentialsDialog(props: DialogProps) {
  const model = useCredentialController(props);
  const cancelLookup = useCredentialLookups(model);
  const formId = useId();
  const { state: s, action, hidden, close } = model;
  const content = emailContent(model) ?? phoneContent(model) ?? editContent(model);
  const error = s.error == null ? undefined : hidden ? t("XcrQN5") : typeof s.error === "string" ? s.error
    : credentialFieldError(s.error, "username") && action !== "username" ? t("TGg/2k") : s.error instanceof DiscordAPIError ? s.error.message : t("XcrQN5");
  const cancel = content.secondary !== undefined ? content.secondary : <Button variant={s.step === "email-warning" ? "brand" : "secondary"} onClick={close}>{t("ETE/oC")}</Button>;
  const submit = s.step === "phone-current" ? <Button onClick={() => model.patch({ step: "form", error: undefined })}>{t("bt75uw")}</Button> :
    !content.noSubmit && <Button type="submit" form={formId} variant={s.step === "email-warning" ? "secondary" : action === "delete" || action === "disable" || s.step === "phone-remove" ? "danger" : "brand"}
      submitting={s.busy} disabled={s.busy || content.disabled}>{content.label ?? t("i4jeWR")}</Button>;
  const footer = content.done ? action === "claim" ? <Button onClick={() => void Browser.OpenURL("https://discord.com/download")}>{t("ygArIV")}</Button>
    : <Button onClick={close}>{t("BddRzS")}</Button> : s.step === "email-warning" ? <>{submit}{cancel}</> : <>{cancel}{submit}</>;
  const shell = { dismissable: !props.passwordOutdated, onClosing: () => { model.session().close(); }, onClose: close, className: "accountCredentials", footer };
  const form = <form id={formId} className="accountCredentialsForm" onSubmit={(event) => { event.preventDefault(); cancelLookup(); void submitCredentials(model); }}>{content.body}
    {error && <Text variant="body-sm/normal" className="accountCredentialError" role="alert">{error}</Text>}
  </form>;
  if (content.graphic) return <IllustratedModal title={content.title} subtitle={content.subtitle} graphic={content.graphic} {...shell}><div className="accountIllustratedBody">{form}</div></IllustratedModal>;
  return <Modal title={content.title} subtitle={content.subtitle} size={content.size ?? "small"} {...shell}>{form}</Modal>;
}
