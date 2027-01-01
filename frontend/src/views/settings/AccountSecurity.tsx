import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Anchor, Button, ContextMenu, Heading, MenuItem, Modal, Popout, Text, TextButton, TextInput, type ModalNotice } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { useDeadline } from "@/components/common/useDeadline";
import { t, tx } from "@/i18n";
import { LinkExternalSmallIcon, MoreHorizontalIcon, PlusSmallIcon, RefreshIcon } from "@/icons";
import { relativeTime } from "@/utils/dates";
import { isMock, proxied } from "@/platform/native";
import { assetURL } from "@/utils/cdn";
import { QRCode } from "@/screens/Login/QRCode";
import { RecoveryCodes, type RecoverySource } from "./AccountRecovery";
import { resendVerificationEmail } from "@/stores/actions/account";
import { credentialFieldError } from "@/stores/accountCredentials";
import {
  canChangeSMS, createAccountSecuritySession, readSecurityKeyCapability, useAccountSecurityGeneration, useAccountSecurityPolicy,
  type AccountSecuritySession, type AuthenticatorEnrollment, type BackupCode, type SecurityKey, type SecurityUser,
} from "@/stores/accountSecurity";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { ButtonSetting, Category, Panel, UnsupportedNotice } from "./ui";
import "./accountSecurity.css";
import { useStreamerMode, hidePersonalInformation } from "./streamerMode";

export interface AccountSecurityPageProps { onAddPhone?: () => Promise<string> }

type Dialog = { kind: "authenticator" } | { kind: "disable-authenticator"; lastFactor: boolean } | { kind: "disable-sms"; phone: SecurityUser["phone"] } | { kind: "register-key" } |
  { kind: "backup" } | { kind: "rename-key"; key: SecurityKey } | { kind: "remove-key"; key: SecurityKey };
type SecurityFlow = { session: AccountSecuritySession } & (
  { dialog: Dialog; revision: number } | { codes: BackupCode[]; source: RecoverySource }
);
type Complete = (codes: BackupCode[], source: RecoverySource) => void;

function canceled(error: unknown) {
  return error instanceof DOMException && ["AbortError", "NotAllowedError"].includes(error.name);
}
function errorMessage(error: unknown) {
  return credentialFieldError(error, "password") ?? (error instanceof Error ? error.message : "Discord did not complete this security operation.");
}

function usePrivateSession() {
  const [session, setSession] = useState<AccountSecuritySession>();
  useEffect(() => {
    const current = createAccountSecuritySession();
    setSession(current);
    return () => current.close();
  }, []);
  return session;
}

function useSecurityAction() {
  const alive = useRef(true);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (failure) { if (alive.current && !canceled(failure)) setError(errorMessage(failure)); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  return { busy, error, run };
}

function ErrorNotice({ error }: { error: string }) {
  return error ? <InlineNotice type="critical" role="alert">{error}</InlineNotice> : null;
}

function SecurityModal({ title, notice, children, session, close, footer, footerInput }: {
  title: ReactNode; notice?: ModalNotice | null; children: ReactNode; session: AccountSecuritySession; close: () => void; footer?: ReactNode; footerInput?: ReactNode;
}) {
  return <Modal title={title} notice={notice} onClosing={() => session.close()} onClose={close} footer={footer} footerInput={footerInput} className="accountSecurityModal">
    {children}
  </Modal>;
}

function AuthenticatorDialog({ session, close, enabled }: {
  session: AccountSecuritySession; close: () => void; enabled: (codes: BackupCode[]) => void;
}) {
  const [enrollment, setEnrollment] = useState<AuthenticatorEnrollment>();
  const [code, setCode] = useState("");
  const { busy, error, run } = useSecurityAction();
  useEffect(() => { void run(async () => { setEnrollment(session.beginAuthenticator()); }); }, [session]);
  return <Modal title={t("cDgKte")} subtitle={t("7NGwtH")} className="accountSecurityModal" onClosing={() => session.close()} onClose={close}>
    <div className="accountSecurityEnrollment">
      <section><div><img alt="" width={100} height={100} src={proxied("https://discord.com/assets/c0a09bd4b521cbd2.png")} /></div>
        <div><Heading variant="heading-xs/semibold">{t("9E74Dx")}</Heading>
          <Text>{tx("A7Aehw", { googleAuthURL: "https://support.google.com/accounts/answer/1066447?hl=en", authyURL: "https://www.authy.com/",
            $link: (label, key, href) => <Anchor key={key} href={href}>{label}</Anchor> })}</Text>
        </div></section>
      {enrollment && <>
        <section><div><div role="img" aria-label={t("91InF1")} className="accountSecurityQR">
          <QRCode url={enrollment.uri} size={128} overlay={false} />
        </div></div><div>
          <Heading variant="heading-xs/semibold">{t("91InF1")}</Heading>
          <Text>{t("hFeBkl")}</Text>
          <Heading variant="heading-xs/semibold" className="accountSecurityManual">{t("76IPwr")}</Heading>
          <Text className="accountSecuritySecret">{enrollment.secret}</Text>
        </div></section>
        <section><div><img alt="" src={proxied("https://discord.com/assets/2e11aacc339bafc1.svg")} /></div><div>
          <Heading variant="heading-xs/semibold">{t("SaD/LY")}</Heading>
          <Text>{t("vI1zic")}</Text>
          <form onSubmit={(event) => { event.preventDefault(); void run(async () => enabled(await session.enableAuthenticator(code))); }}>
            <TextInput aria-label={t("HZPBOd")} value={code} onChange={setCode} placeholder="000 000" autoComplete="one-time-code" inputMode="numeric" maxLength={7} autoFocus readOnly={busy} error={error || undefined} />
            <Button type="submit" submitting={busy} disabled={busy || !/^\d{6}$/.test(code.replaceAll(/\s/g, ""))}>{t("/a5+YV")}</Button>
          </form>
        </div></section>
      </>}
      {!enrollment && <ErrorNotice error={error} />}
    </div>
  </Modal>;
}

function SecurityPassword({ value, onChange, busy, error }: {
  value: string; onChange(value: string): void; busy: boolean; error: string;
}) {
  return <TextInput type="password" revealable required autoComplete="current-password" autoFocus disabled={busy}
    label={t("CIGa+7")} value={value} onChange={onChange} error={error || undefined} />;
}

function BackupDialog({ session, close, verified }: { session: AccountSecuritySession; close: () => void; verified: Complete }) {
  const [email, setEmail] = useState(false);
  const [value, setValue] = useState("");
  const [resent, setResent] = useState(false);
  const { busy, error, run } = useSecurityAction();
  const expires = session.backupChallengeExpiresAt;
  const expired = email && !busy && expires <= Date.now();
  useDeadline(email && !busy && !expired ? expires : Infinity);
  if (expired) {
    setEmail(false);
    setValue("");
    setResent(false);
  }
  const submit = () => void run(async () => {
    if (email) verified(await session.verifyBackupCodes(value), "verified");
    else {
      await session.requestBackupCodes(value);
      setValue("");
      setEmail(true);
    }
  });
  return <SecurityModal title={t(email ? "mGppp/" : "PsQmzU")} session={session} close={close} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button type="submit" submitting={busy} disabled={busy || !value} form="backupProof">{t(email ? "piW6YS" : "ajkYcF")}</Button>
  </>}>
    <form id="backupProof" className="accountSecurityForm" onSubmit={(event) => { event.preventDefault(); if (value) submit(); }}>
      {email ? <>
        <Text className="accountSecurityInstructions">{t("37S9yU")}</Text>
        {resent && <Text role="status" color="text-feedback-positive" className="accountSecurityCard accountSecurityResent">{t("j4qu8n")}</Text>}
        <TextInput key="key" label={t("TjGb4Q")} value={value} onChange={setValue} autoComplete="one-time-code" maxLength={8} autoFocus readOnly={busy} error={error || undefined} />
        <TextButton textVariant="body-sm/normal" disabled={busy} onClick={() => void run(async () => {
          setResent(false); await session.resendBackupCodeEmail(); setValue(""); setResent(true);
        })}>{t("PZgmxv")}</TextButton>
      </> : <SecurityPassword value={value} onChange={setValue} busy={busy} error={error} />}
    </form>
  </SecurityModal>;
}

function ConfirmDialog({ dialog, session, close, changed }: {
  dialog: Exclude<Dialog, { kind: "authenticator" } | { kind: "backup" } | { kind: "register-key" }>;
  session: AccountSecuritySession; close: () => void; changed: () => void;
}) {
  const [lastFactor, setLastFactor] = useState(dialog.kind === "disable-authenticator" && dialog.lastFactor);
  const [value, setValue] = useState("");
  const { busy, error, run } = useSecurityAction();
  const sms = dialog.kind === "disable-sms";
  const rename = dialog.kind === "rename-key";
  const title = sms ? t("KLWnit") : rename ? t("YjuMsf") : dialog.kind === "remove-key" ? t("J/x6ns") : t("D+aE7g");
  const submit = () => void run(async () => {
    switch (dialog.kind) {
      case "disable-sms": await session.disableSMS(value, dialog.phone); break;
      case "disable-authenticator":
        if (await session.disableAuthenticator(lastFactor) === "confirm-last") { setLastFactor(true); return; }
        break;
      case "rename-key": await session.renameKey(dialog.key.id, value); break;
      case "remove-key": await session.removeKey(dialog.key.id, true); break;
    }
    changed();
    close();
  });
  return <SecurityModal title={title} session={session} close={close} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button type="submit" form="securityChange" variant={sms || rename ? "brand" : "danger"} submitting={busy}
      disabled={busy || (sms ? !value : rename && !value.trim())}>
      {sms ? t("cY+Oob") : rename ? t("i4jeWR") : dialog.kind === "remove-key" ? t("+xgS+L") : t("N86XcP")}
    </Button>
  </>}>
    <form id="securityChange" className="accountSecurityForm" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {sms ? <><Text color="text-feedback-warning" className="accountSecurityCard accountSecurityWarning">{t("W0/Duf")}</Text>
        <SecurityPassword value={value} onChange={setValue} busy={busy} error={error} /></> :
        rename ? <TextInput label={t("7yEgJY")} placeholder={dialog.key.name}
          value={value} onChange={setValue} minLength={1} required maxLength={32} autoFocus readOnly={busy} error={error || undefined} /> :
          <><Text>{dialog.kind === "remove-key" ? t("IMKkcn") : lastFactor ? t("xlA7Tl") : t("EA4ZEk")}</Text><ErrorNotice error={error} /></>}
    </form>
  </SecurityModal>;
}

function RegisterKeyDialog({ session, close, changed, complete }: {
  session: AccountSecuritySession; close: () => void; changed: () => void; complete: Complete;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(() => t("I/sJtJ"));
  const [failed, setFailed] = useState<"xSCvBf" | "fEptJP">();
  const { busy, run } = useSecurityAction();
  const start = () => void run(async () => {
    setFailed(undefined);
    try { await session.createKey(); setNaming(true); }
    catch { setFailed("xSCvBf"); }
  });
  const finish = () => void run(async () => {
    try {
      const { codes } = await session.registerKey(name);
      if (codes.length) return complete(codes, "security-key");
      changed();
      close();
    } catch { setNaming(false); setFailed("fEptJP"); }
  });
  return <SecurityModal session={session} close={close} title={t(naming ? "cY/IOu" : busy ? "wePEBF" : "vrOCCk")} notice={failed && !naming ? { message: t(failed) } : null}
    footerInput={naming ? <TextButton disabled={busy} variant="secondary" onClick={() => setNaming(false)}>{t("13/7kX")}</TextButton> : undefined}
    footer={<>
      {!naming && <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>}
      {naming ? <Button submitting={busy} disabled={busy || !name.trim()} onClick={finish}>{t("5dyZ1S")}</Button> :
        <Button submitting={busy} onClick={start}>{t("oibaQa")}</Button>}
    </>}>
    {naming ? <div className="accountSecurityKeyName">
      <img src={assetURL("9a4dbfaf6397d4cc.png")} alt="" />
      <div><Text>{t("Jzd+z/")}</Text>
        <TextInput aria-label={t("Jzd+z/")} value={name} onChange={setName} minLength={1} autoFocus readOnly={busy}
          onKeyDown={(event) => { if (event.key === "Enter" && name.trim()) { event.preventDefault(); finish(); } }} /></div>
    </div> : <Text>{t(busy ? "aVMiX3" : "Lh5vTW")}</Text>}
  </SecurityModal>;
}

function SMSNumber({ phone }: { phone: string }) {
  const [show, setShow] = useState(false);
  return tx(show ? "xDBk/I" : "bnKdnl", {
    phone: show ? phone : phone.slice(-4),
    toggleButton: (_, key) => <TextButton key={key} onClick={() => setShow(!show)}>{t(show ? "fgq1gs" : "dcztdU")}</TextButton>,
  });
}

function useSecurityFlow(refresh: () => void, mfa: boolean | undefined, revision: number, canRemove: boolean) {
  const [flow, setFlow] = useState<SecurityFlow>();
  const action = flow?.session;
  useEffect(() => () => action?.close(), [action]);
  const setDialog = (dialog: Dialog) => setFlow({
    session: createAccountSecuritySession(dialog.kind === "backup" ? "recovery" : undefined), dialog, revision,
  });
  const close = () => setFlow((current) => current?.session === action ? undefined : current);
  const complete: Complete = (codes, source) => {
    if (source !== "verified") refresh();
    if (source === "verified" && !codes.length) { close(); return; }
    setFlow((current) => current && current.session === action ? { session: current.session, codes, source } : current);
  };
  const stale = action?.closed || flow && "dialog" in flow && (
    flow.dialog.kind === "disable-authenticator" && !canRemove ||
    flow.dialog.kind === "disable-sms" && (!canChangeSMS(flow.dialog.phone, false) || flow.revision !== revision) ||
    flow.revision !== revision && (flow.dialog.kind === "remove-key" || flow.dialog.kind === "rename-key" || flow.dialog.kind === "disable-authenticator")
  );
  const dialog = flow && "dialog" in flow && !stale ? flow.dialog : undefined;
  const recovery = flow && "codes" in flow && !stale ? flow : undefined;
  useEffect(() => {
    if (stale || !mfa && (recovery || dialog?.kind === "backup")) setFlow(undefined);
  }, [mfa, recovery, dialog, stale]);
  return { action, dialog, recovery, setDialog, close, complete };
}

function KeyRow({ credential, busy, rename, remove }: {
  credential: SecurityKey; busy: boolean; rename(): void; remove(): void;
}) {
  const last = credential.last_used ? Date.parse(credential.last_used) : null;
  const when = last == null ? null : Date.now() - last < 3_600_000 ? t("TXCmfL") : relativeTime(last);
  return <li>
    <div><Text><bdi>{credential.name}</bdi></Text>
      {when && <Text variant="body-sm/normal" color="text-muted">{t("7JgxF5", { lastUsed: when })}</Text>}
    </div>
    <Popout align="right" spacing={4} renderPopout={({ closePopout }) => (
      <ContextMenu inline onClose={closePopout} aria-label={t("+nrTbK")}>
        <MenuItem id="edit" label={t("bt75uw")} action={rename} disabled={busy} />
        <MenuItem id="delete" label={t("+xgS+L")} color="danger" action={remove} disabled={busy} />
      </ContextMenu>
    )}>
      <Button size="small" variant="icon-only" icon={MoreHorizontalIcon} aria-haspopup="menu" disabled={busy}
        aria-label={`${t("+nrTbK")} ${credential.name}`} title={t("+nrTbK")} />
    </Popout>
  </li>;
}

type SetDialog = (dialog: Dialog) => void;

const accountURL = "https://discord.com/settings/account";

function SecurityKeyHandoff({ refresh }: { refresh(): void }) {
  const [failed, setFailed] = useState(false);
  return <>
    <Anchor href={accountURL} onClick={(event) => {
      event.preventDefault();
      setFailed(false);
      window.addEventListener("focus", refresh, { once: true });
      if (!isMock) void Browser.OpenURL(accountURL).catch(() => {
        window.removeEventListener("focus", refresh);
        setFailed(true);
      });
    }}>{t("q5jLJB")} <LinkExternalSmallIcon size="xs" /></Anchor>{" "}
    <span>{t("ldCE/p")} / {t("m0FidJ")} / {t("Tzs/fw")}</span>
    {failed && <Text tag="span" role="alert" color="text-feedback-critical"> {t("F8FvUy")}</Text>}
  </>;
}

function SecurityKeys({ keys, setDialog, remove, refresh, authorized, busy, verified }: {
  keys: SecurityKey[]; setDialog: SetDialog; remove(key: SecurityKey): void; refresh(): void;
  authorized: boolean; busy: boolean; verified: boolean;
}) {
  return <Category title={t("IBq4Y3")} subtitle={t("yK9edS")} decoration={<div className="accountSecurityActions">
    {verified && authorized && <Button variant="secondary" icon={PlusSmallIcon} disabled={busy}
      onClick={() => setDialog({ kind: "register-key" })}>{t("Tzs/fw")}</Button>}
    {!authorized && <Button size="small" variant="icon-only" icon={RefreshIcon} disabled={busy}
      onClick={refresh} aria-label={t("wzzjk9")} title={t("wzzjk9")} />}
  </div>}>
    {!verified ? <InlineNotice type="warning">{t("uggF7o")}</InlineNotice> : !authorized && <InlineNotice>
      <SecurityKeyHandoff refresh={refresh} />
    </InlineNotice>}
    {!!keys.length && <ul className="accountSecurityKeys">{keys.map((key) => <KeyRow key={key.id} credential={key} busy={busy}
      rename={() => setDialog({ kind: "rename-key", key })} remove={() => remove(key)} />)}</ul>}
  </Category>;
}

function useSecurityData(mfa: boolean | undefined, hidden: boolean, canRemove: boolean) {
  const session = usePrivateSession();
  const revision = useUserStore((state) => hidden ? 0 : state.authenticatorRevision);
  const [reload, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => () => window.removeEventListener("focus", refresh), [refresh]);
  const [snapshot, setSnapshot] = useState<{ keys: SecurityKey[]; revision: number; reload: number }>();
  const setKeys = (keys: SecurityKey[]) => setSnapshot({ keys, revision, reload });
  const { busy, error, run } = useSecurityAction();
  const requested = useRef<{ session: AccountSecuritySession; revision: number; reload: number } | null>(null);
  useEffect(() => {
    if (!session || busy) return;
    const last = requested.current;
    if (last?.session === session && last.revision === revision && last.reload === reload) return;
    requested.current = { session, revision, reload };
    void run(async () => {
      const credentials = hidden ? [] : await session.keys();
      await session.refresh();
      setKeys(credentials);
    });
  }, [session, revision, reload, busy, hidden]);
  const flow = useSecurityFlow(refresh, mfa, revision, canRemove);
  const { setDialog, close } = flow;
  const remove = (key: SecurityKey) => void run(async () => {
    if (!session) return;
    const result = await session.removeKey(key.id);
    setKeys(result.keys);
    if (result.confirm) setDialog({ kind: "remove-key", key: result.confirm });
    else close();
  });
  const disable = () => void run(async () => {
    if (!session) return;
    const keys = await session.keys();
    setKeys(keys);
    setDialog({ kind: "disable-authenticator", lastFactor: keys.length === 0 });
  });
  const keys = snapshot?.revision === revision && snapshot.reload === reload ? snapshot.keys : undefined;
  return { session, keys, busy, error, run, remove, disable, refresh, ...flow };
}

function SecuritySettings({ onAddPhone }: AccountSecurityPageProps) {
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const user = useCurrentUser() as SecurityUser | undefined;
  const [resent, setResent] = useState(false);
  const capability = readSecurityKeyCapability();
  const policy = useAccountSecurityPolicy(user);
  const cryptoAvailable = typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function";
  const readyTOTP = useUserStore((state) => state.readyTOTP);
  const totp = user?.mfa_enabled ? user.authenticator_types?.includes(2) ?? readyTOTP : false;
  const available = !!user?.verified && !hideInfo && cryptoAvailable;
  const canRemove = available && totp === true && !policy.disableAuthenticator;
  const { session, keys, busy, error, run, remove, disable, refresh, action, dialog, recovery, setDialog, close, complete } =
    useSecurityData(user?.mfa_enabled, hideInfo, canRemove);
  const sms = ((user?.flags ?? 0) & 16) !== 0;
  async function enableSMS() {
    if (!session) return;
    const phone = user?.phone || await onAddPhone?.();
    if (!phone) throw new Error("Add and verify a phone number in account settings before enabling SMS authentication.");
    await session.enableSMS(phone);
  }
  const restrictedSMS = policy.sms;
  const verify = () => setDialog({ kind: "backup" });
  if (!keys && !dialog && !recovery) return <Panel><Category title={t("m0FidJ")}>
    <Text role="status">{error || t("MKDeyL")}</Text>
    {error && <Button variant="secondary" onClick={refresh}>{t("w3ND8L")}</Button>}
  </Category></Panel>;
  return <Panel>
    {!hideInfo && keys && <SecurityKeys keys={keys} setDialog={setDialog} remove={remove} refresh={refresh} verified={!!user?.verified}
      authorized={capability.authorized} busy={busy} />}
    <Category title={t("RumMFo")} subtitle={t("iTbTo7")} decoration={available && user.email && totp === false &&
      <Button variant="secondary" disabled={busy} onClick={() => setDialog({ kind: "authenticator" })}>{t("cTNUeD")}</Button>}>
      {!user?.verified && <><InlineNotice type="warning">{t("uggF7o")}</InlineNotice>
        <Button variant="secondary" disabled={busy || !user?.email} onClick={() => void run(async () => {
          if (user) { await resendVerificationEmail(user.id); setResent(true); }
        })}>{t("PZgmxv")}</Button>
        {resent && <Text role="status">{t("j4qu8n")}</Text>}
        <Button variant="secondary" disabled={busy} onClick={refresh}>{t("w3ND8L")}</Button>
      </>}
      {!cryptoAvailable && <InlineNotice>{t("PhHhsj")}</InlineNotice>}
      {totp === undefined && user?.mfa_enabled && <UnsupportedNotice>Discord did not return the account's authenticator types. Refresh before changing authenticator settings.</UnsupportedNotice>}
      {available && totp && <ButtonSetting title={t("lQsY7B")} label={t("N86XcP")}
        subtitle={policy.disableAuthenticator ? policy.disableAuthenticator === "staff" ? t("hxf9fX") : t("OYTCUh") : undefined}
        variant="critical-secondary" disabled={busy || !canRemove} onClick={disable} />}
    </Category>
    {available && totp && <Category title={t("wuHuI5")}
      subtitle={restrictedSMS && t(restrictedSMS === "staff" ? "YJGvuD" : restrictedSMS === "partner" ? "9UucjT" : "9VWpT9")}
      decoration={!sms && <Button variant="secondary" disabled={busy || !!restrictedSMS}
        onClick={() => void run(enableSMS)}>{t("Age7yU")}</Button>}>
      {sms && <ButtonSetting title={t("lQsY7B")} subtitle={user.phone ? <SMSNumber key={user.phone} phone={user.phone} /> : undefined}
        label={t("N86XcP")} variant="critical-secondary" disabled={busy} onClick={() => setDialog({ kind: "disable-sms", phone: user.phone })} />}
    </Category>}
    {user?.mfa_enabled && !hideInfo && (recovery ?
      <RecoveryCodes {...recovery} verify={verify} close={close} regenerated={(codes) => complete(codes, "verified")}
        addPasskey={user.verified && keys?.length === 0 && (capability.authorized ?
          <Button size="small" onClick={() => setDialog({ kind: "register-key" })}>{t("NIFmCJ")}</Button> :
          <SecurityKeyHandoff refresh={refresh} />)} /> :
      <Category title={t("fC9qV0")} subtitle={t("LoOi4S")}>
        <Button size="small" variant="secondary" disabled={busy || !user.verified || !user.email} onClick={verify}>{t("Jc2myK")}</Button>
      </Category>)}
    <ErrorNotice error={error} />
    {dialog && action && (dialog.kind === "authenticator" ?
      <AuthenticatorDialog session={action} close={close} enabled={(codes) => complete(codes, "authenticator")} /> :
      dialog.kind === "backup" ? <BackupDialog session={action} close={close} verified={complete} /> :
      dialog.kind === "register-key" ? <RegisterKeyDialog session={action} close={close} changed={refresh} complete={complete} /> :
      <ConfirmDialog key={dialog.kind} session={action} dialog={dialog} close={close} changed={refresh} />)}
  </Panel>;
}

export function AccountSecurityPage(props: AccountSecurityPageProps) {
  const generation = useAccountSecurityGeneration();
  return <SecuritySettings key={generation} {...props} />;
}
