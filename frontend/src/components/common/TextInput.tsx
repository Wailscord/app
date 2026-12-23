import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { t } from "@/i18n";
import { EyeIcon, EyeSlashIcon } from "@/icons";
import { announce } from "./announce";
import { Field, type FieldIds } from "./Field";
import { cx } from "./cx";
import "./button.css";
import "./input.css";

export function useFieldIds(id?: string): FieldIds {
  const base = useId();
  const controlId = id ?? `${base}input`;
  return { controlId, labelId: `${base}label`, descriptionId: `${base}description`, errorId: `${base}error` };
}

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "prefix" | "size">;

export interface TextInputProps extends NativeInput {
  value?: string;
  onChange?: (value: string, name?: string) => void;
  label?: ReactNode;
  description?: ReactNode;
  helperText?: ReactNode;
  error?: ReactNode;
  prefix?: ReactNode;
  trailing?: ReactNode;
  size?: "sm" | "md";
  revealable?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  fullWidth?: boolean;
  wrapperClassName?: string;
}

interface InputWrapperProps {
  disabled?: boolean;
  error?: boolean;
  readOnly?: boolean;
  fullWidth?: boolean;
  className?: string;
  children: ReactNode;
}

export function InputWrapper({ disabled, error, readOnly, fullWidth = true, className, children }: InputWrapperProps) {
  return (
    <div className="inputContainer" data-full-width={fullWidth}>
      <div className={cx("inputWrapper", className)} data-disabled={disabled || undefined} data-error={error || undefined} data-read-only={readOnly || undefined}>
        {children}
      </div>
    </div>
  );
}

function RevealButton({ revealed, onToggle, disabled }: { revealed: boolean; onToggle: () => void; disabled?: boolean }) {
  const Icon = revealed ? EyeSlashIcon : EyeIcon;
  return (
    <div className="textInputIcon">
      <button
        type="button"
        className="button icon-only input-accessory textInputIconButton"
        aria-label={t(revealed ? "Nusip4" : "nFzpM5")}
        aria-pressed={revealed}
        disabled={disabled}
        onClick={onToggle}
      >
        <Icon size="xs" color="currentColor" />
      </button>
    </div>
  );
}

export function TextInput({
  value,
  onChange,
  label,
  description,
  helperText,
  error,
  prefix,
  trailing,
  size = "md",
  revealable = false,
  inputRef,
  fullWidth = true,
  wrapperClassName,
  className,
  id,
  type = "text",
  disabled,
  readOnly,
  required,
  ...rest
}: TextInputProps) {
  const ids = useFieldIds(id);
  const [revealed, setRevealed] = useState(false);
  const hasError = error != null && error !== "";
  const trailingNode = revealable ? <RevealButton revealed={revealed} onToggle={() => { setRevealed(!revealed); announce(t(revealed ? "SHvAer" : "agstwg")); }} disabled={disabled} /> : trailing;
  const leading = prefix == null ? null : typeof prefix === "string" ? <span className="textInputLeadingText">{prefix}</span> : <div className="textInputIcon">{prefix}</div>;
  return (
    <Field ids={ids} label={label} description={description} helperText={helperText} error={error} required={required} disabled={disabled} className={className}>
      <InputWrapper disabled={disabled} error={hasError} readOnly={readOnly} fullWidth={fullWidth} className={cx("textInputContainer", size === "sm" ? "sm body-sm/normal" : "md body-md/normal", leading != null && "hasLeading", typeof prefix === "string" && "hasLeadingText", trailingNode != null && "hasTrailing", wrapperClassName)}>
        {leading}
        <input
          ref={inputRef}
          id={ids.controlId}
          className="textInput"
          type={revealable && revealed ? "text" : type}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          aria-required={required}
          aria-labelledby={label != null ? ids.labelId : undefined}
          aria-describedby={description != null || helperText != null ? ids.descriptionId : undefined}
          aria-invalid={hasError}
          aria-errormessage={hasError ? ids.errorId : undefined}
          data-mana-component="text-input"
          onChange={(e) => onChange?.(e.currentTarget.value, rest.name)}
          {...rest}
        />
        {trailingNode}
      </InputWrapper>
    </Field>
  );
}

type NativeTextArea = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">;

export interface TextAreaProps extends NativeTextArea {
  value?: string;
  onChange?: (value: string, name?: string) => void;
  label?: ReactNode;
  description?: ReactNode;
  helperText?: ReactNode;
  error?: ReactNode;
  autosize?: boolean;
  showCharacterCount?: boolean;
  textAreaRef?: Ref<HTMLTextAreaElement>;
}

export function TextArea({ value, onChange, label, description, helperText, error, autosize, showCharacterCount, maxLength, textAreaRef, className, id, rows = 3, disabled, readOnly, required, ...rest }: TextAreaProps) {
  const ids = useFieldIds(id);
  const hasError = error != null && error !== "";
  const remaining = showCharacterCount && maxLength != null ? maxLength - (value?.length ?? 0) : undefined;
  const count = remaining != null ? (
    <span role="status" className="textAreaCount body-xs/normal" aria-label={t(remaining > 0 ? "fR1cof" : "c2Jqed", { remainingCharacters: remaining })}>{remaining}</span>
  ) : undefined;
  return (
    <Field ids={ids} label={label} description={description} helperText={helperText} error={error} required={required} disabled={disabled} className={className} trailingHelper={count}>
      <InputWrapper disabled={disabled} error={hasError} readOnly={readOnly} className="textAreaContainer body-md/normal">
        <textarea
          ref={textAreaRef}
          id={ids.controlId}
          className={cx("textArea", autosize && "textAreaAutosize")}
          value={value}
          rows={rows}
          maxLength={maxLength}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          aria-labelledby={label != null ? ids.labelId : undefined}
          aria-invalid={hasError}
          aria-errormessage={hasError ? ids.errorId : undefined}
          data-mana-component="text-area"
          onChange={(e) => onChange?.(e.currentTarget.value, rest.name)}
          {...rest}
        />
      </InputWrapper>
    </Field>
  );
}
