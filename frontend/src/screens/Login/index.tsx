import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { Button, Heading, Modal, Spinner, Text, TextInput } from "@/components/common";
import { ChevronSmallLeftIcon } from "@/icons";
import { AppService, errorText, proxied } from "@/platform/native";
import { usePhone } from "@/platform/phone";
import type { LoginResult } from "@/platform/types";
import { Captcha } from "./Captcha";
import { useChallenge } from "./challenge";
import { sentInstructions, useLoginForm } from "./flow";
import { InviteHeader } from "./InviteHeader";
import { GiftHeader, LinkLogin, UnusableLaunch, useLaunch, type Launch } from "./LaunchLink";
import { LoginInput } from "./LoginInput";
import { MFA } from "./MFA";
import { QRLogin } from "./QRLogin";
import { BlockedAccount, blockedText, inlineLink, InstructionsSent, PhoneCode, ResetPassword, type Instructions } from "./Recovery";
import { InviteRegister, Register } from "./Register";
import { useRegistrationRules } from "./registrationOptions";
import { SuspendedHub } from "./SuspendedHub";
import "./login.css";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { AccountList } from "@/views/accounts/Accounts";
import { pendingWarning, useSettingsRuntime } from "@/views/settings/runtime";
import { useStreamerMode, hidePersonalInformation } from "@/views/settings/streamerMode";

const ARTWORK = "https://discord.com/assets/d8680b1c1576ecc8.svg";

export interface LoginPrompt {
  id: string;
  signal: AbortSignal;
}

function LinkButton({ children, onClick, disabled }: { children: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="authLinkButton" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

interface FormProps {
  hidden: boolean;
  passwordReset?: boolean;
  onForgot: () => void;
  login: string;
  password: string;
  setLogin: (v: string) => void;
  setPassword: (v: string) => void;
  busy: boolean;
  fieldErrors: Record<string, string>;
  onSubmit: () => void;
  id: string;
  standalone?: { onToken: () => void; onBrowser: () => void; onRegister: () => void; onBack?: () => void; launch: Launch | null };
}

function LoginForm({ id, hidden, passwordReset, login, password, setLogin, setPassword, busy, fieldErrors, onSubmit, onForgot, standalone }: FormProps) {
  const form = useRef<HTMLFormElement>(null);
  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!busy) onSubmit();
  };
  return (
    <form ref={form} id={id} hidden={hidden} className="mainLoginContainer" onSubmit={submit}>
      {standalone && (
        <div className="centeringWrapper">
          {standalone.onBack && <div className="goBackButton">
            <Button variant="secondary" icon={ChevronSmallLeftIcon} disabled={busy} onClick={standalone.onBack}>{t("1MrpWO")}</Button>
          </div>}
          {standalone.launch?.kind === "invite" ? <InviteHeader invite={standalone.launch.invite} /> : standalone.launch?.kind === "gift" ? <GiftHeader gift={standalone.launch.gift} /> : <>
            <Heading variant="heading-xl/semibold" level={1} className="authTitle">
              {t("7fNJgA")}
            </Heading>
            <Text variant="body-md/normal" color="text-default">
              {t(passwordReset ? "N9U/9X" : "euS7r4")}
            </Text>
          </>}
        </div>
      )}
      <div className="authBlock">
        <div className="authField">
          <LoginInput disabled={busy} value={login} onChange={setLogin} error={fieldErrors.login ?? fieldErrors.email} autoFocus />
        </div>
        <div className="authField">
          <TextInput label={t("CIGa+7")} required disabled={busy} type="password" revealable value={password} onChange={setPassword} error={fieldErrors.password} autoComplete="current-password" spellCheck={false} name="password" />
        </div>
        <div className="authLinkRow">
          <LinkButton disabled={busy} onClick={() => {
            form.current?.querySelector<HTMLInputElement>("input[name=email]")?.focus();
            onForgot();
          }}>{t("wWIufs")}</LinkButton>
        </div>
        {standalone && <>
          <div className="authSubmit">
            <Button type="submit" fullWidth submitting={busy} disabled={busy}>
              {t("dKhVQN")}
            </Button>
          </div>
          <div className="needAccount">
            <span>{t("tmE73r")}</span>
            <span className="smallRegisterLink">
              <LinkButton disabled={busy} onClick={standalone.onRegister}>{t("pV8xeR")}</LinkButton>
            </span>
          </div>
          <div className="tokenLogin">
            <LinkButton onClick={standalone.onBrowser} disabled={busy}>Log in with your browser</LinkButton>
            <LinkButton onClick={standalone.onToken} disabled={busy}>Log in with token</LinkButton>
          </div>
        </>}
      </div>
    </form>
  );
}

function TokenForm({ onBack, onResult }: { onBack: () => void; onResult: (r: LoginResult) => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const r = await AppService.loginWithToken(token.trim());
      setError(r.error ?? Object.values(r.fieldErrors ?? {}).at(0));
      onResult(r);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="mainLoginContainer" onSubmit={(e) => void submit(e)}>
      <div className="goBackButton">
        <Button variant="secondary" icon={ChevronSmallLeftIcon} disabled={busy} onClick={onBack}>
          Go back
        </Button>
      </div>
      <Heading variant="heading-xl/semibold" level={1} className="authTitle">
        Log in with token
      </Heading>
      <div className="authBlock">
        <div className="authField">
          <TextInput label="Token" required type="password" revealable value={token} onChange={setToken} error={error} autoComplete="off" spellCheck={false} autoFocus />
        </div>
        <div className="authSubmit">
          <Button type="submit" fullWidth submitting={busy} disabled={busy || token.trim() === ""}>
            Log In
          </Button>
        </div>
      </div>
    </form>
  );
}

function DetectingAccount({ onCancel }: { onCancel: () => void }) {
  return <div className="centeringWrapper" role="status">
    <Spinner />
    <Heading variant="heading-xl/semibold" level={1} className="authTitle">{t("S6RMNA")}</Heading>
    <Text className="recoveryText">{t("YZiJbh")}</Text>
    <Button fullWidth variant="secondary" onClick={onCancel}>{t("ETE/oC")}</Button>
  </div>;
}

interface AccountDialog {
  prompt?: LoginPrompt;
  error?: string;
  onClose: () => void;
  onClosing: () => void;
}

type Flow = ReturnType<typeof useLoginForm>;

function StepContent({ flow, prompt, hidePhone }: { flow: Flow; prompt?: LoginPrompt; hidePhone: boolean }) {
  const { step, fields, handle, back, reset } = flow;
  switch (step.kind) {
    case "mfa": return <MFA key={step.ticket} prompt={prompt} ticket={step.ticket} methods={step.methods} hidePhone={hidePhone} onResult={(r) => handle(r)} onBack={back} />;
    case "captcha": return <Captcha challenge={step.challenge} loginPrompt={prompt?.id ?? ""} signal={prompt?.signal} onSolved={flow.onSolved} onCancel={back} busy={fields.busy} />;
    case "token": return <TokenForm onBack={back} onResult={(r) => handle(r)} />;
    case "browser": return <DetectingAccount onCancel={flow.cancelBrowser} />;
    case "blocked": return prompt ? null : <BlockedAccount status={step.status} busy={fields.busy} onRestore={flow.onRestore} onReturn={() => reset()} />;
    case "phone": return <PhoneCode prompt={prompt} phone={step.phone} purpose={step.purpose} onCancel={prompt ? undefined : back}
      onVerified={(token) => step.purpose === "reset" ? flow.setStep({ kind: "reset", token }) : flow.onAuthorized()} />;
    case "reset": return <ResetPassword prompt={prompt} token={step.token} hidePhone={hidePhone} onResult={(r) => handle(r)} onCancel={() => reset()} />;
    default: return null;
  }
}

interface LoginFlowProps {
  modal?: AccountDialog;
  opened?: ReturnType<typeof useLaunch>;
  onBack?: () => void;
}

function LoginFlow({ modal, opened, onBack }: LoginFlowProps) {
  const prompt = modal?.prompt;
  const formId = useId();
  const privateMode = useStreamerMode(hidePersonalInformation);
  const rules = useRegistrationRules(!modal);
  const launch = opened?.launch ?? null;
  const flow = useLoginForm(prompt);
  const { setStep } = flow;
  useEffect(() => {
    if (launch?.kind === "invite" || launch?.kind === "gift") setStep((step) => step.kind === "form" ? { kind: "register" } : step);
  }, [launch, setStep]);
  const challenge = useChallenge(prompt);
  const [sent, setSent] = useState<Instructions>();
  const [recovering, setRecovering] = useState(false);
  const { step, fields } = flow;
  const form = step.kind === "form";
  const showQR = !usePhone() && form && !privateMode && !challenge.screen && launch?.kind !== "unusable" && launch?.kind !== "login";
  async function forgot() {
    if (recovering) return;
    setRecovering(true);
    flow.fail({});
    try {
      const result = await challenge.run((solution) => flow.recover(solution));
      if (result) setSent(sentInstructions(result, flow.account));
    } catch (err) {
      if (!prompt?.signal.aborted) flow.fail({ error: errorText(err) });
    } finally { if (!prompt?.signal.aborted) setRecovering(false); }
  }
  if (step.kind === "suspended") return <SuspendedHub onClose={() => flow.reset()} />;
  let content;
  if (form && launch?.kind === "unusable") {
    content = <UnusableLaunch link={launch.link} onContinue={opened?.dismiss} />;
  } else if (form && launch?.kind === "login") {
    content = <LinkLogin onResult={(r) => {
      if (!r.done) opened?.dismiss();
      flow.handle(r);
    }} onCancel={opened?.dismiss} />;
  } else if (modal && !prompt) {
    content = modal.error == null ? <Spinner aria-label={t("pfChQr")} /> : (
      <Text variant="body-md/normal" color="text-feedback-critical" role="alert">{modal.error}</Text>
    );
  } else if (form) {
    content = <>
      {challenge.screen}
      <div className="authHorizontal">
        <LoginForm id={formId} {...fields} busy={fields.busy || recovering} hidden={!!challenge.screen} passwordReset={step.passwordReset} onForgot={() => void forgot()}
          standalone={modal ? undefined : { onToken: () => flow.setStep({ kind: "token" }), onBrowser: () => void flow.openBrowser(), onRegister: () => flow.setStep({ kind: "register" }), onBack: privateMode ? undefined : onBack, launch }} />
        {showQR && <QRLogin prompt={prompt} />}
      </div>
    </>;
  } else if (step.kind === "register") {
    const joining = launch?.kind === "invite" && (launch.invite.guild || launch.invite.channel);
    content = joining ? <InviteRegister launch={launch} rules={rules} onResult={(r) => flow.handle(r)} onLogin={() => flow.reset()} />
      : <Register invite={launch?.kind === "invite" ? launch.invite : null} gift={launch?.kind === "gift" ? launch.gift : undefined} rules={rules} initialEmail={fields.login} onBack={onBack} onResult={(r) => flow.handle(r)} onLogin={(email) => { flow.reset(); fields.setLogin(email); }} />;
  } else content = <StepContent flow={flow} prompt={prompt} hidePhone={privateMode} />;

  const instructions = sent && <InstructionsSent sent={sent} onClose={() => setSent(undefined)} />;
  if (!modal) return <>
    <section className={showQR ? "authBox authBoxExpanded" : "authBox"} data-theme="dark">{content}</section>
    {instructions}
  </>;
  return <>
    <AddAccountDialog modal={modal} flow={flow} formId={formId} wide={showQR} form={form && !challenge.screen} busy={fields.busy || recovering} onBack={onBack}>{content}</AddAccountDialog>
    {instructions}
  </>;
}

interface AddAccountDialogProps {
  modal: AccountDialog;
  flow: Flow;
  formId: string;
  wide: boolean;
  form: boolean;
  busy: boolean;
  onBack?: () => void;
  children: ReactNode;
}

function AddAccountDialog({ modal, flow, formId, wide, form, busy, onBack, children }: AddAccountDialogProps) {
  const { step } = flow;
  const blocked = step.kind === "blocked" ? blockedText(step.status) : undefined;
  const title = form ? t("bPP34Q") : blocked?.title;
  let footer;
  if (form) footer = <>
    <Button variant="secondary" onClick={onBack}>{t("13/7kX")}</Button>
    <Button type="submit" form={formId} disabled={!modal.prompt || busy} submitting={busy}>{t("3PatSz")}</Button>
  </>;
  else if (blocked) footer = <>
    <Text color="text-subtle">{tx("js2rr5", { $link: inlineLink(flow.onRestore, busy) })}</Text>
    <Button disabled={busy} onClick={() => flow.reset()}>{t("JhDw5o")}</Button>
  </>;
  return <Modal
    className="addAccountModal"
    size={wide ? "large" : "medium"}
    title={title}
    subtitle={form ? <><strong>Wailscord</strong> (unofficial Discord client). {t("rvx0T4")}</> : blocked?.subtitle}
    aria-label={title ? undefined : t("bPP34Q")}
    onClose={modal.onClose}
    onClosing={modal.onClosing}
    footer={footer}
  >
    {children}
  </Modal>;
}

interface AddAccountProps {
  currentId: string;
  onBack: () => void;
  onClose: () => void;
}

export function AddAccountModal({ currentId, onBack, onClose }: AddAccountProps) {
  const controller = useRef<AbortController | null>(null);
  const [request, setRequest] = useState<{ currentId: string; prompt?: LoginPrompt; error?: string }>();
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    const { signal } = active;
    const checkRelease = () => {
      if (!signal.aborted && pendingWarning()) {
        active.abort();
        window.location.reload();
      }
    };
    const unsubscribe = useSettingsRuntime.subscribe(checkRelease);
    queueMicrotask(async () => {
      checkRelease();
      if (signal.aborted) return;
      try {
        const id = await AppService.beginAddAccount(currentId);
        const cancelPrompt = () => {
          void AppService.cancelAddAccount(id).catch((err) => showToast(errorText(err), { kind: "error" }));
        };
        if (signal.aborted) {
          cancelPrompt();
          return;
        }
        signal.addEventListener("abort", cancelPrompt, { once: true });
        setRequest({ currentId, prompt: { id, signal } });
      } catch (err) {
        if (!signal.aborted) setRequest({ currentId, error: errorText(err) });
      }
    });
    return () => {
      unsubscribe();
      active.abort();
    };
  }, [currentId]);

  const cancel = () => controller.current?.abort();
  return <LoginFlow
    key={currentId}
    modal={{ ...(request?.currentId === currentId ? request : undefined), onClose, onClosing: cancel }}
    onBack={() => { cancel(); onBack(); }}
  />;
}

export default function Login() {
  const [hasAccounts, showLogin] = useState<boolean | null>(null);
  const opened = useLaunch();
  if (opened.launch?.kind === "login" && hasAccounts == null) showLogin(true);
  const hidden = useStreamerMode(hidePersonalInformation);
  return (
    <div className="characterBackground">
      <img className="loginArtwork" src={proxied(ARTWORK)} alt="" />
      <header className="loginBrand"><strong>Wailscord</strong> Unofficial Discord client</header>
      {hasAccounts == null && !hidden
        ? <AccountList currentId="" onAdd={showLogin} />
        : <LoginFlow opened={opened} onBack={hasAccounts ? () => showLogin(null) : undefined} />}
    </div>
  );
}
