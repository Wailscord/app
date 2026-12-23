import { useState } from "react";
import { AppService, errorText } from "@/platform/native";
import type { CaptchaSolution, DiscordError, LoginResult } from "@/platform/types";
import { fullLogin, usePhoneCountry } from "./phone";
import { openSuspendedAccount } from "@/stores/actions/suspendedAccount";
import { recordLogin } from "@/stores/loginActions";
import type { Instructions } from "./Recovery";
import type { LoginPrompt } from ".";

export type Step = { kind: "form"; passwordReset?: boolean } | { kind: "mfa"; ticket: string; methods: string[] } |
  { kind: "captcha"; challenge: DiscordError; undelete: boolean } | { kind: "token" } | { kind: "browser" } | { kind: "register" } |
  { kind: "blocked"; status: "disabled" | "deletion" } | { kind: "phone"; purpose: "authorize" | "reset"; phone: string } |
  { kind: "reset"; token: string } | { kind: "suspended" };

function stepAfter(r: LoginResult, account: string, undelete: boolean, prompted: boolean): Step | undefined {
  if (r.mfa != null) return { kind: "mfa", ticket: r.mfa.ticket, methods: r.mfa.methods };
  if (r.captcha != null) return { kind: "captcha", challenge: r.captcha, undelete };
  if (r.status === "suspended") return { kind: "suspended" };
  if (r.status === "login") return { kind: "form", passwordReset: !prompted };
  if (r.status === "disabled" || r.status === "deletion") return { kind: "blocked", status: r.status };
  if (r.status === "phone" && !prompted) return { kind: "phone", purpose: "authorize", phone: account };
}

export function useLoginForm(prompt?: LoginPrompt) {
  const country = usePhoneCountry();
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const account = fullLogin(login, country);

  function fail({ error, fieldErrors }: Pick<LoginResult, "error" | "fieldErrors">) {
    setFieldErrors({ ...(error != null ? { login: error } : {}), ...fieldErrors });
  }
  function handle(r: LoginResult, undelete = false) {
    if (prompt?.signal.aborted) return;
    if (r.userId) recordLogin(r.userId, r.requiredActions);
    const next = stepAfter(r, account, undelete, !!prompt);
    if (next?.kind === "form") reset(next);
    else if (next) {
      if (next.kind === "suspended") openSuspendedAccount();
      if (next.kind === "suspended" || next.kind === "mfa") setPassword("");
      setStep(next);
    } else if (!r.done) {
      fail(r);
      setStep((s) => (s.kind === "token" ? s : { kind: "form" }));
    }
  }
  async function submit(captcha: CaptchaSolution | null, undelete = false) {
    if (prompt?.signal.aborted) return;
    setBusy(true);
    setFieldErrors({});
    try {
      handle(await AppService.login(account, password, captcha, prompt?.id, undelete), undelete);
    } catch (err) {
      if (prompt?.signal.aborted) return;
      fail({ error: errorText(err) });
      setStep({ kind: "form" });
    } finally {
      if (!prompt?.signal.aborted) setBusy(false);
    }
  }
  async function openBrowser() {
    setFieldErrors({});
    setStep({ kind: "browser" });
    try {
      handle(await AppService.loginWithBrowser());
    } catch (err) {
      setStep((current) => current.kind === "browser" ? { kind: "form" } : current);
      fail({ error: errorText(err) });
    }
  }
  function cancelBrowser() {
    setStep({ kind: "form" });
    void AppService.cancelBrowserLogin();
  }
  async function recover(captcha: CaptchaSolution | null = null) {
    const result = await AppService.forgotPassword(account, captcha, prompt?.id);
    if (prompt?.signal.aborted) return result;
    if (result.phone) setStep({ kind: "phone", purpose: "reset", phone: account });
    else if (!result.captcha) fail(result);
    return result;
  }
  function reset(next: Step = { kind: "form" }) {
    setLogin("");
    setPassword("");
    setFieldErrors({});
    setStep(next);
  }
  return {
    step, setStep, handle, account, recover, reset, fail, openBrowser, cancelBrowser,
    onSolved: (solution: CaptchaSolution) => void submit(solution, step.kind === "captcha" && step.undelete),
    onRestore: () => void submit(null, true),
    onAuthorized: () => void submit(null),
    back() {
      if (prompt) return reset();
      setPassword("");
      setFieldErrors({});
      setStep({ kind: "form" });
    },
    fields: { login, password, setLogin, setPassword, busy, fieldErrors, onSubmit: () => void submit(null) },
  };
}

export function sentInstructions(result: { oneTimeLogin?: boolean; phone?: boolean; error?: string; fieldErrors?: Record<string, string> }, login: string): Instructions | undefined {
  if (result.phone || result.error || result.fieldErrors) return;
  return result.oneTimeLogin ? { kind: "link" } : { kind: "email", login };
}
