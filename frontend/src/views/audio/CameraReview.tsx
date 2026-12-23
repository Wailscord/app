import { useState } from "react";
import { Button, Checkbox, Modal, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { setting } from "@/stores/userSettings";
import { useProto } from "@/views/settings/prefs";
import { DeviceField, useDevices } from "./Devices";
import { useAudio } from "./media";
import { cameraPlaying, useCameraPreview } from "./Previews";
import { cameraRequest, type CameraRequest } from "./callVideo";
import { BackgroundPicker } from "./background/Picker";
import type { Background } from "./background/choices";
import { applyBackground, currentBackground, previewSetting, saveBackground } from "./background/preference";

export function shouldPreviewVideo() {
  return setting(...previewSetting) !== false;
}

interface ReviewProps {
  label: string;
  subtitle?: string;
  live?: boolean;
  confirm(request: CameraRequest): void;
  close(): void;
}

function CameraPreview({ label, subtitle, confirm, close, live, background, select }: ReviewProps & {
  background: Background; select(value: Background): void;
}) {
  const inventory = useDevices();
  const [always, setAlways] = useProto(previewSetting, true);
  const { ref, test, ready, failed, deviceId } = useCameraPreview({ refresh: inventory.refresh, onStop: close, background });
  function share(e: React.MouseEvent) {
    if (!e.isTrusted || !ready || !cameraPlaying(ref.current)) return;
    const request = cameraRequest(background, deviceId);
    const edit = applyBackground(background, !!live);
    if (!edit) return;
    test.stop();
    close();
    void saveBackground(edit);
    confirm(request);
  }
  return <Modal title={t(live ? "LAwwbQ" : "/HITVD")} subtitle={subtitle} className="videoConfirmation" onClose={close}
    onClosing={() => test.stop()} footer={<>
      <Checkbox labelType="secondary" checked={always} onChange={setAlways}>{t("3Ppr1h")}</Checkbox>
      <Button disabled={!ready} onClick={share}>{label}</Button>
    </>}>
    <div className="cameraReviewFrame">
      <video className="cameraReview" ref={ref} muted playsInline aria-label={t("8B0UDr")} />
      {failed ? <Text role="alert" color="text-overlay-light">{t("8n9gj5")}</Text> : !ready && <Spinner aria-label={t("pfChQr")} />}
    </div>
    {!live && inventory.devices.some((device) => device.kind === "videoinput" && device.deviceId) &&
      <DeviceField kind="videoinput" inventory={inventory} />}
    <BackgroundPicker value={background} select={select} dismiss={close} />
  </Modal>;
}

export function CameraReview(props: ReviewProps) {
  const input = useAudio((s) => s.videoinput);
  const [background, select] = useState(currentBackground);
  return <CameraPreview key={input} {...props} background={background} select={select} />;
}
