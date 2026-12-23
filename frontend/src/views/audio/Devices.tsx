import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Field, Select, Slider, Text, useFieldIds } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { isMac } from "@/keybinds";
import { refreshed } from "@/stores/copyRefresh";
import { canRouteOutput, deviceOptions, useAudio } from "./media";
import "./audio.css";

interface Inventory {
  devices: MediaDeviceInfo[];
  error: string;
  refresh: () => Promise<void>;
}

export function useDevices(): Inventory {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    if (!navigator.mediaDevices?.enumerateDevices) {
      setError("This browser can’t list devices.");
      return;
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (request !== generation.current) return;
      setDevices(list);
      setError("");
    } catch {
      if (request !== generation.current) return;
      setDevices([]);
      setError("Can’t list devices. Check your system permissions.");
    }
  }, []);
  useEffect(() => {
    void refresh();
    navigator.mediaDevices?.addEventListener("devicechange", refresh);
    return () => {
      generation.current++;
      navigator.mediaDevices?.removeEventListener("devicechange", refresh);
    };
  }, [refresh]);
  return { devices, error, refresh };
}

type AudioKind = "audioinput" | "audiooutput";

interface MenuVolumeProps {
  focused: boolean;
  label: string;
  value: number;
  min?: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  onChangeEnd?: (value: number) => void;
}

export function MenuVolume({ focused, label, value, min, max, disabled, onChange, onChangeEnd }: MenuVolumeProps) {
  const control = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focused) return;
    const menu = control.current?.closest<HTMLElement>('[role="menu"]');
    if (!menu) return;
    function activate(event: globalThis.KeyboardEvent) {
      if (event.target !== menu || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      if (!event.repeat) control.current?.querySelector("input")?.focus();
    }
    menu.addEventListener("keydown", activate);
    return () => menu.removeEventListener("keydown", activate);
  }, [focused]);
  return <div ref={control} className="audioVolume" onKeyDown={(event) => {
    if (event.key !== "Tab" && event.key !== "Enter") return;
    event.preventDefault();
    event.currentTarget.closest<HTMLElement>('[role="menu"]')?.focus({ preventScroll: true });
  }}>
    <div className="audioVolumeLabel">
      <Text variant="body-sm/medium" color="text-strong">{label}</Text>
      <Text variant="body-sm/medium" tabularNumbers>{value}%</Text>
    </div>
    <Slider mini aria-label={label} value={value} min={min} max={max} disabled={disabled} onChange={onChange} onChangeEnd={onChangeEnd} />
  </div>;
}

export function Volume({ kind, focused }: { kind: AudioKind; focused?: boolean }) {
  const input = kind === "audioinput";
  const volume = input ? "inputVolume" : "outputVolume";
  const value = useAudio((s) => s[volume]);
  const disabled = typeof AudioContext === "undefined" || (input && !navigator.mediaDevices?.getUserMedia);
  const max = input ? 100 : 200;
  const onChange = (v: number) => useAudio.setState({ [volume]: v });
  if (focused != null) return <MenuVolume focused={focused} label={t(input ? refreshed("OX2Bnr", "aIe1GX") : refreshed("eATD2B", "uiIi+b"))}
    value={value} max={max} disabled={disabled} onChange={onChange} />;
  const title = input ? t("Rtsr6w") : t("aUJ062");
  return <div className="audioVolume">
    <div className="audioVolumeLabel"><Text variant="body-md/medium" color="text-strong">{title}</Text><Text variant="body-sm/medium" tabularNumbers>{value}%</Text></div>
    <Slider aria-label={title} disabled={disabled} value={value} max={max} onChange={onChange} />
  </div>;
}

export function useOutputPicker(refresh: Inventory["refresh"]) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const picker = navigator.mediaDevices as MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> };
  if (!picker?.selectAudioOutput) return null;
  const choose = picker.selectAudioOutput;
  const pick = async () => {
    setBusy(true);
    setError("");
    try {
      const device = await choose.call(picker);
      useAudio.setState({ audiooutput: device.deviceId === "default" ? "" : device.deviceId });
      await refresh();
    } catch {
      setError("No speaker selected. Check speaker permissions to try again.");
    } finally { setBusy(false); }
  };
  return { busy, error, pick, label: "Choose a speaker" };
}

function OutputPicker({ refresh }: Pick<Inventory, "refresh">) {
  const picker = useOutputPicker(refresh);
  if (!picker) return null;
  const { busy, error, pick, label } = picker;
  return <div><Button size="small" variant="secondary" submitting={busy} onClick={() => void pick()}>{label}</Button>
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </div>;
}

const missing: Partial<Record<MediaDeviceKind, MessageKey>> = { audioinput: "/QIjDA", videoinput: "WKWARY" };

export function useDeviceOptions(inventory: Inventory, kind: MediaDeviceKind) {
  const output = kind === "audiooutput";
  const systemOnly = output && !canRouteOutput();
  const selected = useAudio((s) => s[kind]);
  const options = deviceOptions(systemOnly ? [] : inventory.devices, kind, selected, t(isMac ? "aYrsiB" : "Q3YKwS"));
  const none = missing[kind];
  if (none && inventory.devices.length > 0 && !inventory.devices.some((device) => device.kind === kind)) options[0].label = t(none);
  const hint = systemOnly ? "Choose a speaker in system settings." : inventory.error || (options.length > 1 ? "" :
    kind === "videoinput" ? "Start a preview to allow camera access." : output ? "No other speakers listed." : "Start a mic test to allow microphone access.");
  function select(value: string) { useAudio.setState({ [kind]: value }); }
  return { options, selected, select, hint, allowPicker: output && !systemOnly };
}

export function DeviceField({ inventory, kind }: { inventory: Inventory; kind: MediaDeviceKind }) {
  const ids = useFieldIds();
  const { options, selected, select, hint, allowPicker } = useDeviceOptions(inventory, kind);
  const title = t(kind === "audiooutput" ? "xuYQ0n" : kind === "videoinput" ? "F122Gz" : "UTM8VP");
  return <div className="audioDevices">
    <Field ids={ids} label={title}>
      <Select aria-label={title} disabled={options.length === 1} options={options} value={selected} onChange={select} />
    </Field>
    {hint && <Text variant="body-sm/normal" color="text-subtle">{hint}</Text>}
    {allowPicker && <OutputPicker refresh={inventory.refresh} />}
  </div>;
}
