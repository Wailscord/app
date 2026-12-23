import type { ReactNode } from "react";
import { useProto } from "./prefs";
import { RadioSetting, SelectSetting, ToggleSetting } from "./ui";
import type { RadioOption, SelectOption } from "@/components/common";

export function ProtoToggle({ path, title, subtitle, fallback = true, invert = false, disabled }: { path: readonly string[]; title: ReactNode; subtitle?: ReactNode; fallback?: boolean; invert?: boolean; disabled?: boolean }) {
  const [value, set] = useProto(path, fallback);
  return <ToggleSetting title={title} subtitle={subtitle} value={invert ? !value : value} onChange={(v) => set(invert ? !v : v)} disabled={disabled} />;
}

export function ProtoSelect({ path, title, subtitle, fallback, options }: { path: readonly string[]; title: ReactNode; subtitle?: ReactNode; fallback: string; options: SelectOption<string>[] }) {
  const [value, set] = useProto(path, fallback);
  return <SelectSetting title={title} subtitle={subtitle} value={value} onChange={set} options={options} />;
}

export function ProtoRadio({ path, title, subtitle, fallback, options }: { path: readonly string[]; title: ReactNode; subtitle?: ReactNode; fallback: string; options: RadioOption<string>[] }) {
  const [value, set] = useProto(path, fallback);
  return <RadioSetting title={title} subtitle={subtitle} value={value} onChange={set} options={options} />;
}
