import { useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import { AppService, errorText } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { openModal } from "@/views/menus/shared";
import { openHostSettings } from "./BackgroundConnection";
import { loadPreferences, savePreferences } from "./hostPreferences";
import "./backgroundQuestion.css";

export async function turnOnBackground() {
  try {
    await savePreferences({ background: true, backgroundAsked: true });
  } catch (reason) {
    await savePreferences({ backgroundAsked: true });
    throw reason;
  }
  if (!(await AppService.hostStatus()).batteryExempt) await AppService.openHostSettings("battery");
}

export function BackgroundQuestion({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(answer: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await answer();
      onClose();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  return <Modal size="small" title="Get notifications in the background?" dismissable={false} onClose={onClose} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => void run(() => savePreferences({ backgroundAsked: true }))}>{t("1SzcG6")}</Button>
    <Button submitting={busy} onClick={() => void run(turnOnBackground)}>{t("SwOsUv")}</Button>
  </>}>
    <div className="backgroundQuestion">
      <Text>Discord only sends push notifications to its own app. Wailscord can stay connected instead and tell you about new messages while you use other apps.</Text>
      <Text tag="ul">
        <li>Android shows a permanent notification while Wailscord is connected.</li>
        <li>The open connection uses more battery.</li>
        <li>Android then asks whether Wailscord may run without battery limits. Without that, notifications can be late or missing.</li>
      </Text>
      <Text variant="body-sm/normal" color="text-muted">You can change this at any time in Settings under Notifications.</Text>
      {error && <div className="backgroundQuestionError">
        <Text role="alert" color="text-feedback-critical">{error}</Text>
        <Button size="small" variant="secondary" onClick={() => openHostSettings("notifications")}>Open Android settings</Button>
      </div>}
    </div>
  </Modal>;
}

export function askAboutBackground() {
  if (!isAndroid) return;
  let active = true;
  loadPreferences().then((saved) => {
    if (active && !saved.background && !saved.backgroundAsked) openModal((close) => <BackgroundQuestion onClose={close} />);
  }, (reason: unknown) => console.error("[settings] background question failed", reason));
  return () => { active = false; };
}
