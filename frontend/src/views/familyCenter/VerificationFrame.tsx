import { useLayoutEffect, useRef, useState } from "react";
import { Button, Modal } from "@/components/common";
import { ArrowLargeLeftIcon, RefreshIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { useFamilyCenter } from "@/stores/familyCenter";
import { useUserStore } from "@/stores";

interface FrameProps {
  epoch: number;
  url: string;
  onClose(): void;
  method?: { chooseAnother(): void; complete(): void };
  loggedOut?: boolean;
}

export function listenForVerification(frame: HTMLIFrameElement, { epoch, url, onClose, method, loggedOut }: FrameProps) {
  const origin = new URL(url).origin;
  const { authSession } = useUserStore.getState();
  const stop = () => window.removeEventListener("message", receive);
  function receive(event: MessageEvent<unknown>) {
    if (!frame.contentWindow || event.source !== frame.contentWindow || event.origin !== origin) return;
    if (!loggedOut && !authSession || epoch !== useFamilyCenter.getState().epoch || authSession !== useUserStore.getState().authSession) return;
    if (!event.data || typeof event.data !== "object" || !("eventType" in event.data)) return;
    if (event.data.eventType === "Widget.ExitReview") {
      stop();
      onClose();
    } else if (method && event.data.eventType === "Verification.Result") {
      stop();
      method.complete();
    }
  }
  window.addEventListener("message", receive);
  return stop;
}

export function VerificationFrame(props: FrameProps) {
  const { url, onClose, method } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const [revision, setRevision] = useState(0);
  useLayoutEffect(() => {
    if (frame.current) return listenForVerification(frame.current, props);
  }, [props, revision]);
  return <Modal aria-label={t("eKo6mw")} onClose={onClose} dismissable={false} size="medium" className="familyVerification" footer={<>
    <Button variant="secondary" icon={method ? ArrowLargeLeftIcon : XSmallIcon} onClick={method?.chooseAnother ?? onClose}>{t(method ? "b7Oqdu" : "cpT0Cq")}</Button>
    <Button variant="secondary" icon={RefreshIcon} onClick={() => setRevision((n) => n + 1)}>{t("0vTx7j")}</Button>
  </>}>
    <iframe key={revision} ref={frame} title={t("eKo6mw")} src={url} referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-forms"
      allow="camera; microphone; publickey-credentials-get; publickey-credentials-create" />
  </Modal>;
}
