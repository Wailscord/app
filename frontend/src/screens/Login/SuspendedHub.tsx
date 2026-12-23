import { useEffect, useState, type ReactNode } from "react";
import { Button, Layer, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CircleCheckIcon, CircleErrorIcon, CircleInformationIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { errorText } from "@/platform/native";
import { fetchSuspendedStanding } from "@/stores/actions/accountStanding";
import { verificationWebviewURL } from "@/stores/actions/ageVerificationProvider";
import { closeSuspendedAccount, suspendedRequest, useSuspendedAccount } from "@/stores/actions/suspendedAccount";
import type { VerificationMethods } from "@/views/familyCenter/AgeVerification";
import { SuspendedAgeVerification } from "@/views/familyCenter/SuspendedAgeVerification";
import { VerificationFrame } from "@/views/familyCenter/VerificationFrame";
import { useFamilyCenter } from "@/stores/familyCenter";
import { StandingPanel } from "@/views/settings/AccountStanding";
import "./suspendedHub.css";

const warningHelp = "https://support.discord.com/hc/articles/18210965981847";
interface StatusProps { kind: "info" | "success" | "critical"; message: ReactNode; action?: { label: string; run(): void } }

function Status({ kind, message, action }: StatusProps) {
  const Icon = kind === "success" ? CircleCheckIcon : kind === "critical" ? CircleErrorIcon : CircleInformationIcon;
  return <div className="suspendedStatus" data-kind={kind} role={kind === "critical" ? "alert" : "status"}>
    <Icon size="sm" /><Text variant="body-md/normal">{message}</Text>
    {action && <Button size="small" variant="secondary" onClick={action.run}>{action.label}</Button>}
  </div>;
}

function UnderageReview({ retry }: { retry(): void }) {
  const [methods, setMethods] = useState<number>();
  const [url, setURL] = useState<string>();
  useEffect(() => {
    let live = true;
    suspendedRequest<VerificationMethods>({ action: "methods" }).then((value) => { if (live) setMethods(value.methods.length); }, () => { if (live) setMethods(0); });
    return () => { live = false; };
  }, []);
  async function review() {
    try {
      const reply = await suspendedRequest<{ status?: string; verification_webview_url?: string }>({ action: "manual" });
      if (reply.status === "submitted") return showToast(t("I2H0/E"));
      setURL(verificationWebviewURL(reply.verification_webview_url));
    } catch { showToast(t("1RD2jW"), { kind: "error" }); }
  }
  if (url) return <VerificationFrame loggedOut epoch={useFamilyCenter.getState().epoch} url={url} onClose={() => setURL(undefined)} />;
  if (methods === undefined) return <Status kind="info" message={t("PU8nMu")} />;
  return methods ? <Status kind="critical" message={t("dqbMbn")} action={{ label: t("IcA9iD"), run: retry }} />
    : <Status kind="critical" message={t("VTgFYh")} action={{ label: t("NkTGsC"), run: () => void review() }} />;
}

function AgeStatus({ close, retry }: { close(): void; retry(): void }) {
  const { expired, check } = useSuspendedAccount();
  if (expired) return <Status kind="critical" message={t("rL1kLX")} action={{ label: t("SrY+jH"), run: close }} />;
  switch (check) {
    case "none": return null;
    case "loading": return <Status kind="info" message={t("PU8nMu")} />;
    case "unbanned": return <Status kind="success" message={t("2Qe65J")} action={{ label: t("2jvQ6K"), run: close }} />;
    case "others-remain": return <Status kind="success" message={t("Ie7p1Q")} />;
    case "underage": return <Status kind="critical" message={t("dqbMbn")} action={{ label: t("IcA9iD"), run: retry }} />;
    case "underage-review": return <UnderageReview retry={retry} />;
    case "error": return <Status kind="critical" message={t("4sILBU")} />;
  }
}

export function SuspendedHub({ onClose }: { onClose(): void }) {
  const lifted = useSuspendedAccount((state) => state.check === "unbanned");
  const [verifying, setVerifying] = useState(false);
  const [revision, setRevision] = useState(0);
  function close() {
    onClose();
    closeSuspendedAccount().catch((error: unknown) => showToast(errorText(error), { kind: "error" }));
  }
  return <Layer>
    <div className="suspendedHub" data-theme="dark">
      {!lifted && <div className="suspendedNotice" role="alert">
        <Text variant="body-md/normal" color="text-overlay-light">{t("MG+Bzb")}</Text>
        <Button size="small" variant="overlay-secondary" onClick={() => openContentLink(warningHelp)}>{t("9JceHN")}</Button>
      </div>}
      <div className="suspendedPage">
        <AgeStatus close={close} retry={() => setVerifying(true)} />
        <StandingPanel load={fetchSuspendedStanding} revision={revision} />
        <Button className="suspendedBack" variant="secondary" onClick={close}>{t("j3cG2p")}</Button>
      </div>
      {verifying && <SuspendedAgeVerification onClose={() => setVerifying(false)} onChange={() => setRevision((n) => n + 1)} />}
    </div>
  </Layer>;
}
