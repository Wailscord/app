import { useEffect, useRef } from "react";
import { ContextMenu, Text, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { SettingsIcon } from "@/icons";
import { useKeybinds } from "@/keybinds";
import { openSettings } from "@/views/settings";
import { useDeviceOptions, useDevices, useOutputPicker, Volume } from "./Devices";
import { inputProfiles } from "./InputMode";
import { monitorCallInput, useLiveVoice } from "./liveVoice";
import { setInputProfile, setPushToTalk, toggleDeafen, useAudio } from "./media";

interface DeviceMenuProps {
  output: boolean;
  close: () => void;
}

function InputLevel() {
  const meter = useRef<HTMLMeterElement>(null);
  const channelId = useLiveVoice((s) => s.call?.phase === "connected" ? s.call.channelId : null);
  useEffect(() => {
    if (!channelId || !meter.current) return;
    const controller = new AbortController();
    monitorCallInput(channelId, meter.current, controller.signal);
    return () => controller.abort();
  }, [channelId]);
  if (!channelId) return null;
  return <label className="audioDevices abtn_inputMeter">
    <Text tag="span" variant="body-sm/medium" color="text-strong">{t("ye+BAy")}</Text>
    <meter ref={meter} className="audioMeter" min={0} max={1} />
  </label>;
}

function useDeviceItem(output: boolean): MenuEntry {
  const kind = output ? "audiooutput" : "audioinput";
  const inventory = useDevices();
  const { options, selected, select, hint, allowPicker } = useDeviceOptions(inventory, kind);
  const picker = useOutputPicker(inventory.refresh);
  const devices: MenuEntry[] = options.map(({ value, label, disabled }) => ({
    type: "radio", id: `${kind}-${value}`, label, checked: selected === value,
    disabled: disabled || options.length === 1, action: () => select(value),
    subtext: value === "" && hint ? hint : undefined,
  }));
  if (allowPicker && picker) devices.push({
    type: "item", id: "choose-speaker", label: picker.label, keepOpen: true,
    disabled: picker.busy, action: picker.pick,
    subtext: picker.error ? <span role="alert">{picker.error}</span> : undefined,
  });
  return {
    type: "item", id: `${kind}-devices`, label: t(output ? "6Ww0iH" : "ElbIXN"),
    subtext: options.find((option) => option.value === selected)?.label, children: devices,
  };
}

function useProfileItem(): MenuEntry {
  const profile = useAudio((s) => s.inputProfile);
  const profiles = inputProfiles(useAudio((s) => s.pushToTalk));
  return {
    type: "item", id: "input-profiles", label: t("LM3U3k"),
    subtext: profiles.find((option) => option.value === profile)?.label,
    children: profiles.map(({ value, label, disabled }) => ({
      type: "radio", id: value, label, checked: value === profile, disabled, action: () => setInputProfile(value),
    })),
  };
}

function useTalkItems(): MenuEntry[] {
  const ptt = useAudio((s) => s.pushToTalk);
  const studio = useAudio((s) => s.inputProfile === "studio");
  const hasShortcut = useKeybinds((bindings) => bindings.some((b) => b.enabled && b.action === "pushToTalk" && b.shortcut));
  return hasShortcut ? [{
    type: "checkbox", id: "input-mode", label: t("Q8gkVL"), checked: ptt, disabled: studio, action: () => setPushToTalk(!ptt),
  }] : [];
}

function volumeItem(output: boolean, level: boolean): MenuEntry {
  return { type: "control", id: output ? "output" : "input", control: ({ focused }) => <>
    <Volume kind={output ? "audiooutput" : "audioinput"} focused={focused} />
    {level && <InputLevel />}
  </> };
}

export const volumeItems = (): MenuEntry[] => [volumeItem(false, false), volumeItem(true, false)];

function settingsItem(): MenuEntry {
  return { type: "item", id: "voice-settings", label: t("NiTd0e"), icon: SettingsIcon, action: () => openSettings("voice-video") };
}

function AudioMenu({ groups, close }: { groups: MenuEntry[][]; close(): void }) {
  return <ContextMenu inline variant="fixed" className="abtn_deviceMenu" aria-label={t("ZR1Ss6")} onClose={close}
    items={groups.map((items) => ({ type: "group", items }))} />;
}

export function DeviceMenu({ output, close }: DeviceMenuProps) {
  const devices = useDeviceItem(output), profile = useProfileItem(), talk = useTalkItems();
  return <AudioMenu close={close} groups={[
    output ? [devices] : [devices, profile],
    [volumeItem(output, !output)],
    output ? [settingsItem()] : [...talk, settingsItem()],
  ]} />;
}

export function TrayAudioMenu({ close }: { close(): void }) {
  const input = useDeviceItem(false), output = useDeviceItem(true), profile = useProfileItem(), talk = useTalkItems();
  const deafened = useAudio((s) => s.deafened);
  return <AudioMenu close={close} groups={[
    [input, profile, output],
    [volumeItem(false, true), volumeItem(true, false)],
    [...talk, { type: "checkbox", id: "deafen", label: t("wjcRFX"), checked: deafened, action: toggleDeafen }, settingsItem()],
  ]} />;
}
