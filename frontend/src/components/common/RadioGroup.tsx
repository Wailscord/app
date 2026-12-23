import { useId, type ComponentType, type ReactNode } from "react";
import type { IconProps } from "@/icons";
import { Text } from "./Text";
import { cx } from "./cx";
import { useToggleAnimation } from "./useToggleAnimation";
import "./text.css";
import "./radio.css";

export function RadioIndicator({ selected, disabled, standalone = false }: { selected?: boolean; disabled?: boolean; standalone?: boolean }) {
  const anim = useToggleAnimation(selected);
  const svg = (
    <svg aria-hidden focusable="false" className="radioIndicator" width={20} height={20} viewBox="0 0 40 40" fill="none" shapeRendering="geometricPrecision">
      <circle cx={20} cy={20} r={20} className="outerRadioBase" />
      <circle cx={20} cy={20} r={20} className="outerRadioFill" />
      <circle cx={20} cy={20} r={8} className="innerDotRadio" />
    </svg>
  );
  if (!standalone) return svg;
  return (
    <span className={cx("standaloneRadioIndicator", anim)} data-selected={selected ?? false} data-disabled={disabled ?? false}>
      {svg}
    </span>
  );
}

export interface RadioOption<V extends string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  icon?: ComponentType<IconProps>;
}

export interface RadioGroupProps<V extends string> {
  options: RadioOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  disabled?: boolean;
  "aria-label"?: string;
  className?: string;
}

function RadioOptionRow<V extends string>({ option, name, selected, disabled, onChange }: { option: RadioOption<V>; name: string; selected: boolean; disabled: boolean; onChange: (v: V) => void }) {
  const id = useId();
  const anim = useToggleAnimation(selected);
  const Icon = option.icon;
  return (
    <label className={cx("radioGroupOption", Icon != null && "withLeadingIcon", anim)} data-selected={selected || undefined} data-disabled={disabled || undefined}>
      <input
        type="radio"
        className="hiddenVisually"
        name={name}
        value={option.value}
        checked={selected}
        disabled={disabled}
        aria-labelledby={`${id}label`}
        aria-describedby={option.description != null ? `${id}description` : undefined}
        onChange={() => onChange(option.value)}
      />
      <RadioIndicator />
      {Icon != null && <Icon className="radioItemIcon" size="sm" color="currentColor" aria-hidden />}
      <Text id={`${id}label`} tag="span" variant="body-md/normal">
        {option.label}
      </Text>
      {option.description != null && (
        <Text id={`${id}description`} className="radioDescription" variant="body-sm/normal" color="text-subtle">
          {option.description}
        </Text>
      )}
    </label>
  );
}

export function RadioGroup<V extends string>({ options, value, onChange, disabled = false, className, ...aria }: RadioGroupProps<V>) {
  const name = useId();
  return (
    <div role="radiogroup" className={cx("radioGroup", className)} aria-disabled={disabled || undefined} {...aria}>
      {options.map((o) => (
        <RadioOptionRow key={o.value} option={o} name={name} selected={o.value === value} disabled={disabled || (o.disabled ?? false)} onChange={onChange} />
      ))}
    </div>
  );
}
