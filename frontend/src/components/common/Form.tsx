import { useId, type ElementType, type ReactNode } from "react";
import { Text } from "./Text";
import { cx } from "./cx";
import "./form.css";

type TitleTag = "h1" | "h2" | "h3" | "h4" | "h5" | "label" | "legend";

export interface FormTitleProps {
  tag?: TitleTag;
  required?: boolean;
  disabled?: boolean;
  error?: ReactNode;
  htmlFor?: string;
  id?: string;
  faded?: boolean;
  className?: string;
  children?: ReactNode;
}

export function FormTitle({ tag = "h5", required, disabled, error, htmlFor, id, faded, className, children }: FormTitleProps) {
  const Tag: ElementType = tag;
  return (
    <Tag
      id={id}
      htmlFor={tag === "label" ? htmlFor : undefined}
      className={cx("formTitle", tag, `defaultMargin${tag}`, error == null && (tag === "label" || tag === "legend" ? null : "defaultColor"), error != null && "error", disabled && "disabled", faded && "faded", className)}
    >
      {children}
      {required && error == null && <span className="required">*</span>}
      {error != null && (
        <span className="errorMessage">
          <span className="errorSeparator">-</span>
          {error}
        </span>
      )}
    </Tag>
  );
}

export interface FormSectionProps {
  title?: ReactNode;
  tag?: TitleTag;
  titleId?: string;
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}

export function FormSection({ title, tag = "h5", titleId, disabled, className, children }: FormSectionProps) {
  return (
    <section className={cx("formSection", className)} aria-labelledby={title != null ? titleId : undefined}>
      {title != null && (
        <FormTitle tag={tag} id={titleId} disabled={disabled}>
          {title}
        </FormTitle>
      )}
      {children}
    </section>
  );
}

export interface FormTextProps {
  type?: "description" | "label" | "placeholder" | "error" | "success";
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}

const FORM_TEXT_COLOR = {
  description: "text-subtle",
  label: "text-default",
  placeholder: "text-muted",
  error: "text-feedback-critical",
  success: "text-feedback-positive",
} as const;

export function FormText({ type = "description", disabled, className, children }: FormTextProps) {
  return (
    <Text variant="body-sm/normal" color={FORM_TEXT_COLOR[type]} className={cx("formText", type, disabled && "disabled", className)}>
      {children}
    </Text>
  );
}

export function FormDivider({ className }: { className?: string }) {
  return <div role="separator" className={cx("formDivider", className)} />;
}

export interface FormItemProps {
  title?: ReactNode;
  description?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  error?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function FormItem({ title, description, required, disabled, error, className, children }: FormItemProps) {
  const id = useId();
  return (
    <div className={cx("formItem", disabled && "disabled", className)} role="group" aria-labelledby={title != null ? id : undefined}>
      {title != null && (
        <FormTitle tag="h5" id={id} required={required} disabled={disabled} error={error}>
          {title}
        </FormTitle>
      )}
      {description != null && <FormText className="formItemDescription">{description}</FormText>}
      {children}
    </div>
  );
}
