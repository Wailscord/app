import { useState, type ComponentPropsWithRef, type MouseEvent } from "react";
import { Button, ContextMenu, KeyCombo, Modal, openContextMenu, Popout, Text, Tooltip, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { ClipsIcon, SettingsIcon } from "@/icons";
import { clipKeybind, useKeybinds } from "@/keybinds";
import { useCurrentUser } from "@/stores/user";
import { openSettings } from "@/views/settings/store";
import { saveClip, startClipping, stopClipping, useClipCapture, type ClipSource } from "./capture";
import { clipLengthLabel } from "./ClipCaptureSettings";
import { clipFrameRates, clipLengths, clipResolutions, updateClipSettings, useClipSettings, type ClipSettings } from "./clipSettings";
import { useClipSupport } from "./library";

export function useCaptureDisclosure() {
  const seconds = useClipSettings((s) => s.clipsLength / 1000);
  return `Keep up to ${seconds} seconds of this screen share in memory, without sound. Only clips you save stay on this device. Pausing or ending the stream turns clipping off.`;
}

export function ClipConsent({ source, close }: { source: ClipSource; close(): void }) {
  const shortcut = useKeybinds(clipKeybind);
  const disclosure = useCaptureDisclosure();
  const live = useClipCapture((s) => s.source === source && s.phase === "off");
  if (!live) return null;
  return <Modal title={t("h8rgrK")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("4gTnU0")}</Button>
    <Button icon={ClipsIcon} onClick={(event) => {
      if (!event.isTrusted || document.hidden) return;
      close();
      void startClipping(source);
    }}>{t("h8rgrK")}</Button>
  </>}>
    <Text>{disclosure}</Text>
    {shortcut && <div className="screenClipShortcut body-sm/medium">{t("s52pju")} <KeyCombo shortcut={shortcut} /></div>}
  </Modal>;
}

function ClipButton({ enabled, label, ...button }: ComponentPropsWithRef<"button"> & { enabled: boolean; label: string }) {
  const shortcut = useKeybinds(clipKeybind);
  return <Tooltip text={enabled ? <>{t("s52pju")}{shortcut && <> <KeyCombo shortcut={shortcut} /></>}</> : t("Jc3hn1")} shouldShow={!button["aria-expanded"]}>
    <button type="button" className="pbtn_button pbtn_enabled screenClipControl wc-focus-ring" {...button}
      data-clipping={enabled} onContextMenu={openClipSettingsMenu} aria-label={label} aria-haspopup="menu"><ClipsIcon size="refresh_sm" /></button>
  </Tooltip>;
}

function openClipSettingsMenu(event: MouseEvent) {
  const { clipsQuality, clipsLength } = useClipSettings.getState();
  const radios = <T extends number>(id: string, values: readonly T[], current: number, label: (value: T) => string, save: (value: T) => void): MenuEntry[] =>
    values.map((value) => ({ type: "radio", id: `${id}-${value}`, label: label(value), checked: value === current, action: () => save(value) }));
  const resolution = (value: number) => value ? t("TEOC0I", { resolution: value }) : t("XjXqzh");
  const rate = (fps: number) => t("eztvbI", { fps });
  const quality = (change: Partial<ClipSettings["clipsQuality"]>) => updateClipSettings({ clipsQuality: { ...clipsQuality, ...change } });
  openContextMenu(event, (close) => <ContextMenu aria-label={t("J1hsY2")} onClose={close} items={[
    { type: "group", items: [
      { type: "item", id: "clips-length", label: t("OgfUio"), subtext: clipLengthLabel(clipsLength),
        children: radios("length", clipLengths, clipsLength, clipLengthLabel, (value) => updateClipSettings({ clipsLength: value })) },
      { type: "item", id: "clips-resolution", label: t("aFudZJ"), subtext: resolution(clipsQuality.resolution),
        children: radios("resolution", clipResolutions, clipsQuality.resolution, resolution, (value) => quality({ resolution: value })) },
      { type: "item", id: "clips-framerate", label: t("2wScL1"), subtext: rate(clipsQuality.frameRate),
        children: radios("framerate", clipFrameRates, clipsQuality.frameRate, rate, (value) => quality({ frameRate: value })) },
    ] },
    { type: "group", items: [{ type: "item", id: "clips-settings", label: t("J1hsY2"), action: () => openSettings("clips") }] },
  ]} />);
}

function ClipMenu({ source }: { source: ClipSource }) {
  const [confirm, setConfirm] = useState(false);
  const phase = useClipCapture((s) => s.phase);
  const shortcut = useKeybinds(clipKeybind);
  const enabled = phase !== "off";
  const label = t(enabled ? "Q0dnKS" : "z2jK6X");
  return <>
    <Popout position="top" align="right" animation="none" renderPopout={({ closePopout }) =>
      <ContextMenu inline aria-label={label} onClose={closePopout} items={[
        { type: "item", id: "save-clip", label: t(phase === "saving" ? "NBMK9m" : "s52pju"), icon: ClipsIcon,
          subtext: shortcut && <KeyCombo shortcut={shortcut} />, disabled: phase !== "recording", action: () => { void saveClip(); } },
        { type: "checkbox", id: "enable-clips", label: t("h8rgrK"), checked: enabled,
          action: () => { if (enabled) stopClipping(); else setConfirm(true); } },
        { type: "item", id: "clips-gallery", label: t("MXaLEM"), icon: SettingsIcon, action: () => openSettings("clips") },
      ]} />}>
      <ClipButton enabled={enabled} label={label} />
    </Popout>
    {confirm && <ClipConsent source={source} close={() => setConfirm(false)} />}
  </>;
}

export function ClipControl() {
  const source = useClipCapture((s) => s.source);
  const nitro = useCurrentUser()?.premium_type === 2;
  const supported = useClipSupport(!!source && nitro);
  return source && supported ? <ClipMenu key={source.share} source={source} /> : null;
}
