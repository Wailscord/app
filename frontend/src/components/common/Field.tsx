import type { ComponentType, ReactNode } from "react";
import { t } from "@/i18n";
import { CircleCheckIcon, CircleErrorIcon, type IconProps } from "@/icons";
import { Text } from "./Text";
import { cx } from "./cx";
import "./field.css";

export interface FieldIds {
  controlId: string;
  labelId: string;
  descriptionId: string;
  errorId: string;
}

export interface FieldProps {
  ids: FieldIds;
  label?: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
  success?: ReactNode;
  helperText?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  layout?: "vertical" | "horizontal" | "horizontal-responsive";
  badge?: ReactNode;
  icon?: ComponentType<IconProps>;
  trailingHelper?: ReactNode;
  className?: string;
  children: ReactNode;
}

function HelperText({ ids, error, success, helperText, trailing }: { ids: FieldIds; error?: ReactNode; success?: ReactNode; helperText?: ReactNode; trailing?: ReactNode }) {
  let content: ReactNode = null;
  if (error != null && error !== "") {
    content = (
      <div className="statusMessageContainer" role="alert">
        <CircleErrorIcon size="xs" color="var(--text-feedback-critical)" />
        <Text variant="body-xs/normal" color="text-feedback-critical" id={ids.errorId}>
          {error}
        </Text>
      </div>
    );
  } else if (success != null && success !== "") {
    content = (
      <div className="statusMessageContainer">
        <CircleCheckIcon size="xs" color="var(--text-feedback-positive)" role="img" aria-label={t("1MXXPf")} />
        <Text variant="body-xs/normal" color="text-feedback-positive">
          {success}
        </Text>
      </div>
    );
  } else if (helperText != null) {
    content = (
      <Text variant="body-xs/normal" color="text-subtle" id={ids.descriptionId}>
        {helperText}
      </Text>
    );
  }
  if (content == null && trailing == null) return null;
  return (
    <div className="helperTextContainer">
      {content ?? <div />}
      {trailing}
    </div>
  );
}

export function Field({ ids, label, description, error, success, helperText, required, disabled, layout = "vertical", badge, icon: Icon, trailingHelper, className, children }: FieldProps) {
  const hasLabel = label != null && label !== "";
  const hasDescription = description != null && description !== "";
  return (
    <div
      className={cx("fieldContainer", className)}
      data-layout={layout}
      data-has-description={hasDescription || undefined}
      data-disabled={disabled || undefined}
    >
      {(hasLabel || hasDescription) && (
        <div className="fieldLabelContainer">
          {hasLabel && (
            <Text tag="label" id={ids.labelId} htmlFor={ids.controlId} variant="body-md/medium" color="text-strong" className="fieldLabel">
              {Icon && <Icon size="xs" aria-hidden className="fieldIcon" />}
              {label}
              {required && (
                <Text tag="span" aria-hidden variant="body-md/normal" color="text-feedback-critical" className="fieldRequired">
                  *
                </Text>
              )}
              {badge && <span className="fieldBadge">{badge}</span>}
            </Text>
          )}
          {hasDescription && (
            <Text variant="body-sm/normal" color="text-subtle" className="fieldDescription" id={ids.descriptionId}>
              {description}
            </Text>
          )}
        </div>
      )}
      <div className="fieldControl">
        {children}
        <HelperText ids={ids} error={error} success={success} helperText={helperText} trailing={trailingHelper} />
      </div>
    </div>
  );
}
