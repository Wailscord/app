import { useId, type ReactNode } from "react";
import { CheckmarkSmallBoldIcon } from "@/icons";
import { Text } from "./Text";
import { cx } from "./cx";
import { useToggleAnimation } from "./useToggleAnimation";
import "./text.css";
import "./checkbox.css";

export interface CheckboxProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  description?: ReactNode;
  displayOnly?: boolean;
  labelType?: "primary" | "secondary";
  className?: string;
  "aria-label"?: string;
  children?: ReactNode;
}

function Indicator() {
  return (
    <div className="checkboxIndicator" aria-hidden>
      <svg className="checkboxCheckmark" width={20} height={20} viewBox="0 0 20 20" fill="none" aria-hidden>
        <circle className="checkboxDot" cx="10" cy="10" r="1.1" fill="currentColor" />
      </svg>
      <CheckmarkSmallBoldIcon className="checkboxCheckStroke" size="sm" color="currentColor" />
    </div>
  );
}

export function Checkbox({ checked, onChange, disabled = false, description, displayOnly = false, labelType = "primary", className, children, ...aria }: CheckboxProps) {
  const id = useId();
  const anim = useToggleAnimation(checked);
  const hasLabel = children != null && children !== "";
  const cls = cx("checkboxOption", hasLabel && "labeled body-md/normal", anim, !displayOnly && "spacing", className);
  const content = (
    <>
      <Indicator />
      {hasLabel && (
        <Text tag="span" id={`${id}label`} className="checkboxLabel" variant="body-md/normal" color={labelType === "primary" ? "text-strong" : "text-subtle"}>
          {children}
        </Text>
      )}
      {hasLabel && description != null && (
        <Text id={`${id}description`} className="checkboxDescription" variant="body-sm/normal" color="text-subtle">
          {description}
        </Text>
      )}
    </>
  );
  if (displayOnly) {
    return (
      <div className={cls} data-selected={checked || undefined} data-disabled={disabled || undefined}>
        {content}
      </div>
    );
  }
  return (
    <label className={cls} data-selected={checked || undefined} data-disabled={disabled || undefined} data-mana-component="checkbox">
      <input
        type="checkbox"
        className="hiddenVisually"
        checked={checked}
        disabled={disabled}
        aria-labelledby={hasLabel ? `${id}label` : undefined}
        aria-describedby={hasLabel && description != null ? `${id}description` : undefined}
        onChange={(e) => onChange?.(e.currentTarget.checked)}
        {...aria}
      />
      {content}
    </label>
  );
}
