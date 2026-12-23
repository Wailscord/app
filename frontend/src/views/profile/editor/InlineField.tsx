import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Text, cx, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { CircleErrorIcon } from "@/icons";

interface Props {
  label: string;
  editLabel?: string;
  value: string;
  placeholder: string;
  maxLength: number;
  preview?: ReactNode;
  multiline?: boolean;
  className?: string;
  style?: CSSProperties;
  error?: string;
  trailing?: ReactNode;
  commit(value: string): void;
}

export function InlineField({ label, editLabel = label, value, placeholder, maxLength, preview, multiline, className, style, error, trailing, commit }: Props) {
  const [draft, setDraft] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const editing = draft !== undefined;
  const tooLong = (draft ?? value).length > maxLength;
  function finish(keep: boolean, focus: boolean) {
    if (!editing) return;
    if (keep && draft !== value) commit(draft);
    setDraft(undefined);
    if (focus) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }
  useEscapeLayer(() => finish(false, true), editing);
  const input = {
    autoFocus: true, value: draft ?? "", placeholder, className: "pe-input", style, spellCheck: multiline, autoComplete: "off",
    "aria-label": label, "aria-invalid": tooLong || undefined, "aria-errormessage": tooLong ? errorId : undefined,
    onChange: (event: { currentTarget: { value: string } }) => setDraft(event.currentTarget.value),
    onBlur: () => finish(true, false),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      finish(true, true);
    },
  };
  const message = tooLong ? t("ICT5S6", { maxLength }) : error;
  return <div className={cx("pe-field", className, multiline && "is-multiline", message && "is-invalid")}>
    <div className="pe-control">
      {editing ? multiline ? <textarea {...input} rows={4} /> : <input {...input} type="text" /> : <div className="pe-value">
        {value ? preview ?? value : <Text tag="span" variant="body-sm/normal" color="text-muted">{placeholder}</Text>}
        <button ref={button} type="button" className="pe-edit wc-focus-ring" aria-label={editLabel} aria-expanded={false} aria-describedby={message ? errorId : undefined} onClick={() => setDraft(value)} />
      </div>}
      {trailing}
    </div>
    {message && <div id={errorId} className="pe-error" role="alert"><CircleErrorIcon size="xs" color="currentColor" /><Text variant="body-xs/normal" color="none">{message}</Text></div>}
  </div>;
}
