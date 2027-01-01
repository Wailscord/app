import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Layer, Modal, Text, TextInput, useEscapeLayer, useFocusLock } from "@/components/common";
import { isSocialLayer } from "@/discord/oauthScopes";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { AppService, proxied } from "@/platform/native";
import { beginOAuth, type AppConsent } from "@/stores/actions/appInstall";
import { approveDevice, denyDevice, deviceCodeError, isPlayStation, userCodeLength, verifyDeviceCode, type DeviceRequest } from "@/stores/actions/deviceActivation";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { assetURL } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { NativeOAuthConsentDetails, OAuthReviewButton, SignedInAs } from "./OAuthConsent";
import { OAuthError, OAuthLoading } from "./OAuthStatus";
import "./deviceActivation.css";

type Step = { name: "code" } | { name: "review" | "success" | "error"; request: DeviceRequest };

const artwork = (hash: string) => proxied(`https://cdn.discordapp.com/assets/content/${hash}.png`);

function CodeEntry({ accepted }: { accepted: (request: DeviceRequest) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function submit(value: string) {
    if (busy || value.length !== userCodeLength) return;
    setBusy(true);
    setError("");
    try {
      const request = await verifyDeviceCode(() => mounted.current, value);
      if (mounted.current) accepted(request);
    } catch (reason) {
      if (mounted.current) { setError(deviceCodeError(reason)); setBusy(false); }
    }
  }
  function change(value: string) {
    setCode(value);
    setError("");
    void submit(value);
  }
  return <form className="deviceCard deviceCode" onSubmit={(event) => { event.preventDefault(); void submit(code); }}>
    <div className="deviceText">
      <Heading variant="heading-xl/semibold">{t("KYPNUv")}</Heading>
      <div className="deviceEntry">
        <Text variant="body-md/medium">{t("xRHk7f")}</Text>
        <TextInput aria-label={t("KYPNUv")} placeholder={t("0tbz6x", { number: userCodeLength })} maxLength={userCodeLength} autoComplete="off" autoFocus
          spellCheck={false} value={code} onChange={change} error={error} />
      </div>
    </div>
    <Button type="submit" fullWidth submitting={busy} disabled={code.length !== userCodeLength}>{t("3PatSz")}</Button>
  </form>;
}

function Review({ request, denied, granted, failed }: { request: DeviceRequest; denied: () => void; granted: () => void; failed: () => void }) {
  const [consent, setConsent] = useState<AppConsent>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const { clientId, scopes } = request;
    beginOAuth({ kind: "oauth", clientId, scopes, permissions: "0", locked: false, grant: {} }, () => active)
      .then((review) => { if (active) setConsent(review); }, (reason: unknown) => { if (active) setError(reason); });
    return () => { active = false; };
  }, [request]);
  if (error) return <OAuthError error={error} close={denied} />;
  if (!consent) return <OAuthLoading close={denied} />;
  async function decide(approved: boolean) {
    setBusy(true);
    if (!approved) { await denyDevice(request); denied(); return; }
    try { await approveDevice(request); granted(); }
    catch { failed(); }
  }
  function logout() {
    const account = getCurrentUserId();
    if (account) void AppService.logout(account).catch(failed);
  }
  const { application, disclosures } = consent;
  return <Modal aria-label={application.name} className="nativeOAuthConsentModal theme-dark" dismissable={!busy} onClose={() => void decide(false)} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => void decide(false)}>{t("ETE/oC")}</Button>
    <OAuthReviewButton submitting={busy} onClick={() => void decide(true)}>{t("y+/PE9")}</OAuthReviewButton>
  </>}>
    <NativeOAuthConsentDetails external trustedName application={application} scopes={consent.scopes} disclosures={disclosures} header={<SignedInAs onLogout={logout} />} />
  </Modal>;
}

function Result({ image, title, body, action, onAction }: { image?: ReactNode; title: string; body?: string; action: string; onAction: () => void }) {
  return <div className="deviceCard">
    {image}
    <div className="deviceText">
      <Heading variant="heading-xl/semibold">{title}</Heading>
      {body && <Text>{body}</Text>}
    </div>
    <Button fullWidth autoFocus onClick={onAction}>{action}</Button>
  </div>;
}

function Success({ request, done }: { request: DeviceRequest; done: () => void }) {
  const social = isSocialLayer(request.scopes);
  const image = isPlayStation(request.clientId) ? "c155b6ac1aeaf22db13c1195d742154bbf6bc02b787c5cfeeadc7b580501eb2f"
    : social ? "03d8faedfa507d8254fc77917112a8485a813c78b276b4fe19391e0b2f62a119" : undefined;
  const body = request.twoWayLinkCode != null ? t("QhATl2") : social ? t("vBPvK3") : undefined;
  return <Result image={image && <img className="deviceArt" src={artwork(image)} alt="" />} title={t("qDtJmD")} body={body} action={t("i4jeWR")} onAction={done} />;
}

export function DeviceActivation({ close }: { close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>({ name: "code" });
  const owner = useRef(useUserStore.getState().authSession);
  const valid = useUserStore((state) => state.authSession === owner.current);
  useFocusLock(ref);
  useEscapeLayer(close);
  useEffect(() => { if (!valid) close(); }, [valid, close]);
  const restart = () => setStep({ name: "code" });
  let content: ReactNode;
  if (step.name === "code") content = <CodeEntry accepted={(request) => setStep({ name: "review", request })} />;
  else if (step.name === "success") content = <Success request={step.request} done={close} />;
  else if (step.name === "error") content = <Result image={<img src={assetURL("a37490430fba083d.png")} width={254} height={127} alt="" />} title={t("3dgwPD")} body={t("/GAO1P")} action={t("7NqTJn")} onAction={restart} />;
  return <>
    <Layer><div ref={ref} className="layer deviceActivation" role="dialog" aria-modal aria-label={t("KYPNUv")} tabIndex={-1}>
      <img className="deviceArtwork" src={assetURL("d8680b1c1576ecc8.svg")} alt="" />
      <img className="deviceLogo" src={assetURL("bbbc3d376d38e7bc.svg")} width={130} height={36} alt="" />
      <Button className="deviceClose theme-dark" variant="overlay-secondary" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={close} />
      {content}
    </div></Layer>
    {step.name === "review" && <Review request={step.request} denied={restart}
      granted={() => setStep({ name: "success", request: step.request })} failed={() => setStep({ name: "error", request: step.request })} />}
  </>;
}

export function openDeviceActivation() {
  if (useUserStore.getState().authSession) openModal((close) => <DeviceActivation close={close} />);
}
