import { useEffect, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { verificationWebviewURL } from "@/stores/actions/ageVerificationProvider";
import { requestSuspendedVerification, suspendedRequest, watchSuspendedAge } from "@/stores/actions/suspendedAccount";
import { isAgeVerificationCoolingDown, recordAgeVerificationCooldown, useAgeVerificationCooldown } from "@/stores/ageVerificationCooldown";
import { refreshed } from "@/stores/copyRefresh";
import { useFamilyCenter } from "@/stores/familyCenter";
import { MethodPicker, type VerificationMethod, type VerificationMethods } from "./AgeVerification";
import { VerificationFrame } from "./VerificationFrame";

export function SuspendedAgeVerification({ onClose, onChange }: { onClose(): void; onChange(): void }) {
  const [requestedAt] = useState(() => Math.floor(Date.now() / 1000));
  const [methods, setMethods] = useState<VerificationMethods | null>(null);
  const [error, setError] = useState<"load" | "open" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState<VerificationMethod | null>(null);
  const [url, setURL] = useState<string>();
  const limited = useAgeVerificationCooldown();
  useEffect(() => {
    let live = true;
    suspendedRequest<VerificationMethods>({ action: "methods" }).then((value) => { if (live) setMethods(value); }, () => { if (live) setError("load"); });
    return () => { live = false; };
  }, [attempt]);
  function reload() {
    setMethods(null);
    setError(null);
    setAttempt(attempt + 1);
  }
  async function pick(method: VerificationMethod) {
    if (active || isAgeVerificationCoolingDown()) return;
    setActive(method);
    setError(null);
    try {
      const { verification_webview_url: target } = await requestSuspendedVerification(method.method, method.vendor);
      setURL(verificationWebviewURL(target));
    } catch (reason) {
      if (recordAgeVerificationCooldown(reason)) showToast(t("XtOb8Q"), { kind: "error" });
      else {
        setError("open");
        showToast(t(refreshed("c6kn6F", "IK9rxE")), { kind: "error" });
      }
    } finally { setActive(null); }
  }
  if (url) return <VerificationFrame loggedOut epoch={useFamilyCenter.getState().epoch} url={url} onClose={onClose} method={{
    chooseAnother: () => setURL(undefined),
    complete: () => {
      onClose();
      void watchSuspendedAge(requestedAt, onChange);
    },
  }} />;
  return <MethodPicker title={t("/kgWIg")} methods={methods} error={error} busy={!!active} active={active} limited={limited}
    onPick={(method) => void pick(method)} onReload={reload} onClose={onClose} />;
}
