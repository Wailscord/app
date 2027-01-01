import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/common";
import { t } from "@/i18n";
import type { MFAStepUpChallenge, MFAVerification } from "@/platform/types";
import { api } from "@/stores/actions/messages";
import { openModal } from "@/views/menus/shared";
import { MFAForm } from "./MFAForm";
import { useStreamerMode, hidePersonalInformation } from "../settings/streamerMode";

function MFAPrompt<T>({ challenge, verify, signal, cancel }: {
  challenge: MFAStepUpChallenge;
  verify: (proof: MFAVerification) => Promise<T>;
  signal: AbortSignal;
  cancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const hideInfo = useStreamerMode(hidePersonalInformation);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => { if (!mounted.current) cancel(); });
    };
  }, [cancel]);
  return <Modal className="mfaModal" size="small" title={t("saHocI")} dismissable={!busy} onClosing={cancel} onClose={cancel}>
    <MFAForm stepUp
      methods={challenge.methods.map((method) => method.type)}
      signal={signal}
      cancel={cancel}
      hidePhone={hideInfo}
      onBusyChange={setBusy}
      verify={async (method, data) => {
        const offered = challenge.methods.find((entry) => entry.type === method);
        if (!offered || signal.aborted) throw new DOMException("MFA cancelled", "AbortError");
        await verify({ ticket: challenge.ticket, mfa_type: offered.type, data });
      }}
      sendSMS={async () => {
        const response = await api<{ phone?: string }>("POST", "/auth/mfa/sms/send", { ticket: challenge.ticket }, undefined, undefined, signal);
        return response.phone;
      }}
    />
  </Modal>;
}

export function promptForMFA<T>(challenge: MFAStepUpChallenge, verify: (proof: MFAVerification) => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("MFA cancelled", "AbortError"));
      return;
    }
    const lifetime = new AbortController();
    let settled = false;
    let close: (() => void) | undefined;
    const cleanup = () => {
      signal.removeEventListener("abort", cancel);
      lifetime.abort();
      close?.();
    };
    const cancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException("MFA cancelled", "AbortError"));
    };
    const finish = async (proof: MFAVerification): Promise<T> => {
      if (settled || signal.aborted) throw new DOMException("MFA cancelled", "AbortError");
      const result = await verify(proof);
      if (settled || signal.aborted) throw new DOMException("MFA cancelled", "AbortError");
      settled = true;
      cleanup();
      resolve(result);
      return result;
    };
    signal.addEventListener("abort", cancel, { once: true });
    close = openModal(() => <MFAPrompt challenge={challenge} verify={finish} signal={lifetime.signal} cancel={cancel} />);
    if (settled) close();
  });
}
