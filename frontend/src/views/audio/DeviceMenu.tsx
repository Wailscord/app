import { useEffect, useRef } from "react";
import { ContextMenu, Text, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { SettingsIcon } from "@/icons";
import { useKeybinds } from "@/keybinds";
import { openSettings } from "@/views/settings";
import { useDeviceOptions, useDevices, useOutputPicker, Volume } from "./Devices";
import { inputProfiles } from "./InputMode";
import { monitorCallInput, useLiveVoice } from "./liveVoice";
import { setInputProfile, setPushToTalk, useAudio } from "./media";

interface DeviceMenuProps {
  output: boolean;
  minimal?: boolean;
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

export function DeviceMenu({ output, minimal = false, close }: DeviceMenuProps) {
  const kind = output ? "audiooutput" : "audioinput";
  const inventory = useDevices();
  const { options, selected, select, hint, allowPicker } = useDeviceOptions(inventory, kind);
  const picker = useOutputPicker(inventory.refresh);
  const profile = useAudio((s) => !output && s.inputProfile);
  const ptt = useAudio((s) => !output && s.pushToTalk);
  const profiles = output ? [] : inputProfiles(ptt);
  const hasShortcut = useKeybinds((bindings) => !output && bindings.some((b) => b.enabled && b.action === "pushToTalk" && b.shortcut));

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
  const choices: MenuEntry[] = [{
    type: "item", id: `${kind}-devices`, label: t(output ? "6Ww0iH" : "ElbIXN"),
    subtext: options.find((option) => option.value === selected)?.label, children: devices,
  }];
  if (!output) choices.push({
    type: "item", id: "input-profiles", label: t("LM3U3k"),
    subtext: profiles.find((option) => option.value === profile)?.label,
    children: profiles.map(({ value, label, disabled }) => ({
      type: "radio", id: value, label, checked: value === profile, disabled, action: () => setInputProfile(value),
    })),
  });

  const controls: MenuEntry[] = [{
    type: "control", id: output ? "output" : "input", control: ({ focused }) => <>
      <Volume kind={kind} focused={focused} />
      {!output && !minimal && <InputLevel />}
    </>,
  }];

  const actions: MenuEntry[] = [];
  if (!output && (minimal || hasShortcut)) actions.push({
    type: "checkbox", id: "input-mode", label: t("Q8gkVL"), checked: ptt,
    disabled: profile === "studio", action: () => setPushToTalk(!ptt),
  });
  actions.push({ type: "item", id: "voice-settings", label: t("NiTd0e"), icon: SettingsIcon, action: () => openSettings("voice-video") });
  return <ContextMenu inline={!minimal} variant="fixed" className="abtn_deviceMenu" aria-label={t("ZR1Ss6")} onClose={close}
    items={[{ type: "group", items: choices }, { type: "group", items: controls }, { type: "group", items: actions }]} />;
}
