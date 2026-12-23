import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Heading, Modal, Spinner, Text } from "@/components/common";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { isMock, proxied } from "@/platform/native";
import { getCurrentUser } from "@/stores/user";
import { refreshAgeVerificationResult, type watchGuardianAge } from "@/stores/actions/ageGroup";
import { refreshed } from "@/stores/copyRefresh";
import { useFamilyCenter } from "@/stores/familyCenter";
import { t, tx } from "@/i18n";
import { FamilyError } from "./shared";
import { IdCardIcon, VideoSelfieIcon, CreditCardIcon, GoogleNeutralIcon, KeyIcon, UnknownGameIcon, ChevronSmallRightIcon, LinkExternalSmallIcon, WarningIcon } from "@/icons";
import { showToast } from "@/extensions/registry";
import { useExperimentBucket, useUserStore } from "@/stores";
import { usesIncodeSDK, verificationTarget, type IncodeVerificationSession, type VerificationResponse } from "@/stores/actions/ageVerificationProvider";
import { useLurkingStore } from "@/stores/lurking";
import { manualAgeReviewExperiment } from "@/stores/actions/manualAgeReview";
import { useAgeVerificationCooldown, isAgeVerificationCoolingDown, recordAgeVerificationCooldown } from "@/stores/ageVerificationCooldown";
import { ManualReviewFallback } from "./ManualAgeReview";
import { VerificationFrame } from "./VerificationFrame";

export interface VerificationMethod {
  method: number;
  vendor: string | number;
  title: string;
  description: string;
  provided_by?: string | null;
  icon?: { paths: { d: string; fill_rule?: string }[] } | null;
}
export interface VerificationMethods { methods: VerificationMethod[]; footer_message?: string | null; outage_banner_message?: string | null }

function MethodIcon({ method, icon }: VerificationMethod) {
  const Icon = method === 1 ? IdCardIcon : method === 3 ? VideoSelfieIcon : method === 5 ? CreditCardIcon
    : method === 9 ? GoogleNeutralIcon : method === 10 ? KeyIcon : null;
  if (Icon) return <Icon size="md" />;
  if (!icon) return <UnknownGameIcon size="md" />;
  return <svg width={24} height={24} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    {icon.paths.map(({ d, fill_rule }, i) => <path key={i} d={d} fillRule={fill_rule === "evenodd" ? "evenodd" : undefined} />)}
  </svg>;
}

export interface FamilyVerificationHost {
  runIncode(session: IncodeVerificationSession, signal: AbortSignal): Promise<void>;
}

function useVerificationSession(onClose: () => void) {
  const session = useFamilyCenter((state) => state.epoch);
  const auth = useUserStore((state) => state.authSession);
  const connected = useLurkingStore((state) => state.connected);
  const [{ epoch, owner }] = useState(() => ({ epoch: session, owner: auth }));
  const active = !!owner && connected && session === epoch && auth === owner;
  const ownsSession = useCallback(() => !!owner && epoch === useFamilyCenter.getState().epoch &&
    owner === useUserStore.getState().authSession && useLurkingStore.getState().connected, [epoch, owner]);
  const current = useRef(true);
  const cancellation = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    current.current = true;
    const controller = new AbortController();
    cancellation.current = controller;
    return () => { current.current = false; controller.abort(); cancellation.current = null; };
  }, [active]);
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  return { epoch, active, ownsSession, current, cancellation };
}

interface AgeVerificationProps {
  onClose: () => void;
  onComplete?: () => void | Promise<void>;
  methodLifecycle?: ReturnType<typeof watchGuardianAge>;
  host?: FamilyVerificationHost;
  speaking?: boolean;
}

function useVerificationMethods(ownsSession: () => boolean) {
  const manual = useExperimentBucket(manualAgeReviewExperiment) === 1;
  const incode = useExperimentBucket("2026-06-age-verification-incode") === 1;
  const [error, setError] = useState<"load" | "withdrawn" | "open" | "refresh" | "unchanged" | null>(null);
  const [methods, setMethods] = useState<VerificationMethods | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = (withdrawn = false) => {
    setMethods(null);
    setError(withdrawn ? "withdrawn" : null);
    setRevision((value) => value + 1);
  };
  useEffect(() => {
    if (!ownsSession()) return;
    let canceled = false;
    void api<VerificationMethods>("GET", "/age-verification/methods/v2").then((value) => {
      if (canceled || !ownsSession()) return;
      if (!Array.isArray(value.methods)) throw new Error("Missing age verification methods");
      setMethods(value);
    }).catch(() => { if (!canceled && ownsSession()) setError("load"); });
    return () => { canceled = true; };
  }, [ownsSession, revision]);
  const preflight = manual && !incode && revision === 0;
  const waiting = preflight && !methods && error !== "load";
  const fallback = preflight && methods?.methods.length === 0 && methods.outage_banner_message == null;
  return { methods, reload, incode, error, setError, waiting, fallback };
}

function useAgeVerification({ onClose, onComplete, methodLifecycle, host }: AgeVerificationProps) {
  const [busy, setBusy] = useState<VerificationMethod | "browser" | "refresh" | null>(null);
  const [browser, setBrowser] = useState<{ method: VerificationMethod; before?: number | null } | null>(null);
  const [url, setURL] = useState<string | null>(null);
  const limited = useAgeVerificationCooldown();
  const { epoch, active, ownsSession, current, cancellation } = useVerificationSession(onClose);
  const { methods, reload, incode, error, setError, waiting, fallback } = useVerificationMethods(ownsSession);
  const needsBrowser = (method: VerificationMethod) => !host && usesIncodeSDK(method.vendor, incode);
  async function openBrowser() {
    if (!browser || busy || !ownsSession() || isAgeVerificationCoolingDown()) return;
    const before = browser.before === undefined ? getCurrentUser()?.age_verification_status ?? null : browser.before;
    setBusy("browser");
    setError(null);
    try {
      if (!isMock) await Browser.OpenURL("https://discord.com/settings/account-status");
      if (current.current && ownsSession()) setBrowser({ method: browser.method, before });
    } catch {
      if (current.current && ownsSession()) setError("open");
    } finally { if (current.current && ownsSession()) setBusy(null); }
  }
  function anotherMethod() {
    setError(null);
    setBrowser(null);
  }
  const complete = useCallback(async (before?: number | null) => {
    if (!current.current || !ownsSession()) return;
    setBusy("refresh");
    setError(null);
    try {
      const changed = await (methodLifecycle ? methodLifecycle.complete(before) : refreshAgeVerificationResult(before));
      if (!current.current || !ownsSession()) return;
      if (!changed) return setError("unchanged");
      await onComplete?.();
      if (current.current && ownsSession()) onClose();
    } catch {
      if (current.current && ownsSession()) setError("refresh");
    } finally { if (current.current) setBusy(null); }
  }, [current, ownsSession, methodLifecycle, onComplete, onClose, setError]);
  const start = async (method: VerificationMethod) => {
    const signal = cancellation.current?.signal;
    if (!signal || signal.aborted || busy || !ownsSession()) return;
    if (isAgeVerificationCoolingDown()) {
      showToast(t("XtOb8Q"), { kind: "error" });
      return;
    }
    setError(null);
    if (needsBrowser(method)) return setBrowser({ method });
    setBusy(method);
    methodLifecycle?.start();
    let response: VerificationResponse | undefined;
    try {
      response = await api<VerificationResponse>("POST", "/age-verification/verify/v2",
        { method: method.method, vendor: method.vendor }, undefined, undefined, signal);
      if (signal.aborted || !ownsSession()) return;
      const target = verificationTarget(response, incode);
      if (typeof target === "string") {
        setURL(target);
        return;
      }
      if (!host) throw new Error("Missing native verification host");
      await host.runIncode(target, signal);
      if (!signal.aborted && ownsSession()) await complete();
    } catch (reason) {
      if (!ownsSession()) return;
      const throttled = !response && recordAgeVerificationCooldown(reason);
      if (!current.current) return;
      methodLifecycle?.cancel();
      if (throttled) showToast(t("XtOb8Q"), { kind: "error" });
      else if (reason instanceof DiscordAPIError && reason.code === 50603) reload(true);
      else {
        setError("open");
        showToast(t(refreshed("c6kn6F", "IK9rxE")), { kind: "error" });
      }
    } finally { if (current.current && ownsSession()) setBusy(null); }
  };
  if (!active || waiting) return null;
  return { methods, busy, error, url, setURL, epoch, fallback, limited, complete, reload, start, needsBrowser, browser, openBrowser, anotherMethod };
}

function VerificationWarning({ message }: { message: string }) {
  return <div className="familyVerificationWarning" role="status">
    <WarningIcon size="sm" color="var(--icon-feedback-warning)" />
    <Text variant="body-sm/medium">{message}</Text>
  </div>;
}

export function AgeVerification(props: AgeVerificationProps) {
  const state = useAgeVerification(props);
  if (!state) return null;
  const { onClose } = props;
  const { methods, busy, error, url, setURL, epoch, fallback, limited, complete, reload, start, browser } = state;
  if (fallback) return <ManualReviewFallback epoch={epoch} onClose={onClose} />;
  if (url) return <VerificationFrame epoch={epoch} url={url} onClose={onClose} method={{
    chooseAnother: () => { props.methodLifecycle?.cancel(); setURL(null); },
    complete: () => { setURL(null); void complete(); },
  }} />;
  if (browser) return <Modal title={browser.method.title} className="familyVerificationBrowser" size="medium" onClose={onClose} footer={<>
    <Button variant="secondary" disabled={!!busy} onClick={state.anotherMethod}>{t("b7Oqdu")}</Button>
    {browser.before !== undefined && <Button submitting={busy === "refresh"} disabled={!!busy} onClick={() => void complete(browser.before)}>{t("4E1M8D")}</Button>}
  </>}>
    <Text>Sign in to the same account on discord.com. Choose a method there, then come back to check your status. Wailscord doesn't receive your ID or video.</Text>
    <div className="familyVerificationDestination">
      <Text variant="body-md/medium">{t("GI2mea")} / {t("DVywUB")}</Text>
      <Button variant={browser.before === undefined ? "brand" : "secondary"} icon={LinkExternalSmallIcon} disabled={!!busy || limited}
        submitting={busy === "browser"} onClick={() => void state.openBrowser()}>{t("q5jLJB")}</Button>
    </div>
    {limited && <VerificationWarning message={t("ltj4So")} />}
    {error === "open" && <Text role="alert" color="text-feedback-critical">{t("1RD2jW")}</Text>}
    {error === "refresh" && <FamilyError />}
    {error === "unchanged" && <Text role="status" color="text-subtle">Discord hasn't reported a new age group for this account yet.</Text>}
  </Modal>;
  return <MethodPicker title={t(props.speaking ? "lSWVTM" : "/kgWIg")} methods={methods} error={error} limited={limited} onClose={onClose} onReload={() => reload()}
    subtitle={props.speaking ? t("S/xS/w") : undefined} busy={busy != null} active={typeof busy === "object" ? busy : null}
    external={state.needsBrowser} onPick={(method) => void start(method)} />;
}

export interface MethodPickerProps {
  title: string;
  subtitle?: string;
  methods: VerificationMethods | null;
  error: "load" | "withdrawn" | "open" | "refresh" | "unchanged" | null;
  busy: boolean;
  active: VerificationMethod | null;
  limited: boolean;
  external?(method: VerificationMethod): boolean;
  onPick(method: VerificationMethod): void;
  onReload(): void;
  onClose(): void;
}

export function MethodPicker({ title, subtitle, methods, error, busy, active, limited, external, onPick, onReload, onClose }: MethodPickerProps) {
  const empty = methods?.methods.length === 0;
  return <Modal aria-label={title} onClose={onClose} size="medium" className="familyVerificationPicker">
    <div className="familyVerificationHeader">
      <img className="familyVerificationArt" alt="" src={proxied("https://cdn.discordapp.com/assets/content/78be134dd5dcecb7d0b26e1aead0c61f79a95c93893a4acc82c9828c87d2165a.svg")} />
      <Heading variant="heading-xl/semibold">{title}</Heading>
      <Text variant="body-md/normal" color="text-subtle">{subtitle ?? tx("22HSSI", { handleOnHelpUrlHook: "https://support.discord.com/hc/articles/30326565624343" })}</Text>
    </div>
    {!methods && error !== "load" && <Spinner type="spinningCircle" />}
    {error === "withdrawn" && <Text role="status" color="text-feedback-critical">{t("vVwFCK")}</Text>}
    {error === "open" && <Text role="alert" color="text-feedback-critical">{t("1RD2jW")}</Text>}
    {error === "refresh" && <FamilyError />}
    {!!methods?.methods.length && methods.outage_banner_message != null && <VerificationWarning message={methods.outage_banner_message} />}
    {limited && <VerificationWarning message={t("ltj4So")} />}
    {error === "load" || empty ? <div className="familyVerificationError" role="alert">
      <Text color="text-feedback-critical">{t(error === "load" ? "Bkmk4Y" : "cR6336")}</Text>
      <Button variant="secondary" size="small" onClick={onReload}>{t("hDvmYP")}</Button>
    </div> : methods && <div className="familyMethods">
      {methods.methods.map((method) => {
        const leaves = external?.(method);
        return <button key={`${method.method}:${method.vendor}`} type="button" className="familyMethod"
          disabled={busy || limited} aria-busy={active === method} onClick={() => onPick(method)}>
          <span className="familyMethodIcon"><MethodIcon {...method} /></span>
          <span className="familyMethodDetails">
            <Text variant="body-md/normal" color="text-strong">{method.title}</Text>
            <Text variant="body-sm/normal" color="text-muted">{leaves ? t("2ixEBi") : method.description}</Text>
            {method.provided_by && <Text variant="body-sm/normal" color="text-muted">{method.provided_by}</Text>}
          </span>
          {active === method ? <Spinner type="spinningCircle" /> : leaves ? <LinkExternalSmallIcon size="refresh_sm" /> : <ChevronSmallRightIcon size="refresh_sm" />}
        </button>;
      })}
      {methods.footer_message && <Text className="familyMethodFooter" variant="body-sm/normal" color="text-muted">{methods.footer_message}</Text>}
    </div>}
  </Modal>;
}
