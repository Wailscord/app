import { useState } from "react";
import { ContextMenu, Popout, Tooltip, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { BlurBackgroundIcon, ChevronSmallDownIcon, EyeIcon, SettingsIcon, VideoIcon } from "@/icons";
import { openSettings } from "@/views/settings/store";
import { cameraRequest, type CameraRequest } from "./callVideo";
import { useDeviceOptions, type useDevices } from "./Devices";
import { useCameraPreview } from "./Previews";
import "./IncomingCamera.css";

type Inventory = ReturnType<typeof useDevices>;

export function IncomingCamera({ onClose, onPlaying, refresh }: {
  onClose(): void; onPlaying(video: HTMLVideoElement, camera: CameraRequest): void; refresh: Inventory["refresh"];
}) {
  const { ref, choice, deviceId } = useCameraPreview({ onStop: onClose, refresh });
  return <div className="incomingCamera" aria-hidden="true">
    <video ref={ref} muted playsInline onPlaying={e => onPlaying(e.currentTarget, cameraRequest(choice, deviceId))} />
  </div>;
}

interface MenuProps {
  inventory: Inventory;
  review(): void;
}

export function CameraMenu({ inventory, review, background = false, settings = false, close }: MenuProps & { background?: boolean; settings?: boolean; close(): void }) {
  const { options, selected, select } = useDeviceOptions(inventory, "videoinput");
  const items: MenuEntry[] = options.map(({ value, label, disabled }) => ({
    type: "radio", id: `videoinput-${value}`, label, disabled, checked: selected === value, action: () => select(value),
  }));
  return <ContextMenu variant="fixed" inline aria-label={t("F122Gz")} onClose={close} items={[
    settings ? { type: "item", id: "videoinput-devices", label: t("F122Gz"), subtext: options.find(({ value }) => value === selected)?.label, children: items } :
      { type: "group", label: t("F122Gz"), items },
    { type: "group", items: [
      { type: "item", id: "change-video-background", icon: background ? BlurBackgroundIcon : EyeIcon, label: t(background ? "mZKxHb" : "vkV93/"), action: review },
      ...(settings ? [{ type: "item" as const, id: "video-settings", icon: SettingsIcon, label: t("LKzQSF"), action: () => openSettings("camera") }] : []),
    ] },
  ]} />;
}

export function VideoAnswer({ inventory, review, picker, label, hint, disabled, answer }: MenuProps & {
  picker: boolean; label: string; hint?: string; disabled: boolean; answer(event: React.MouseEvent): void;
}) {
  const [open, setOpen] = useState(false);
  if (!picker && open) setOpen(false);
  const button = <Tooltip text={hint ?? label} shouldShow={!open}>
    <button type="button" className="incomingAccept incomingVideo wc-focus-ring" aria-label={label}
      aria-description={hint} aria-disabled={disabled} onClick={e => { e.stopPropagation(); answer(e); }}>
      <VideoIcon size="refresh_sm" />
    </button>
  </Tooltip>;
  if (!picker) return button;
  return <Popout position="top" animation="fade" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <CameraMenu inventory={inventory} review={review} close={closePopout} />}>
    <div className="incomingCameraActions" onContextMenu={e => { e.preventDefault(); setOpen(true); }}>
      {button}
      <button type="button" className="incomingCaret wc-focus-ring" aria-label={t("jO7lgy")} aria-haspopup="menu" aria-expanded={open}>
        <ChevronSmallDownIcon size="xs" />
      </button>
    </div>
  </Popout>;
}
