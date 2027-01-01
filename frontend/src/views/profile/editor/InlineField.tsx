import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Text, cx, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { RichInput } from "../RichInput";
import "./editor.css";

interface Shared {
  label: string;
  value: string;
  placeholder: string;
  maxLength: number;
  className?: string;
  error?: string;
  commit(value: string): void;
}

interface Props extends Shared {
  preview?: ReactNode | ((text: string, focused: boolean) => ReactNode);
  multiline?: boolean;
  disabled?: boolean;
  helper?: string;
  style?: CSSProperties;
  trailing?: ReactNode;
}

function Problem({ id, children }: { id: string; children: string }) {
  return <div id={id} className="pe-error" role="alert"><CircleErrorIcon size="xs" color="currentColor" /><Text variant="body-xs/normal" color="none">{children}</Text></div>;
}

export function InlineField({ label, value, placeholder, maxLength, preview, multiline, className, style, error, helper, disabled, trailing, commit }: Props) {
  const [draft, setDraft] = useState<string>();
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const id = useId();
  const focused = draft !== undefined, text = draft ?? value;
  const tooLong = text.length > maxLength;
  useEscapeLayer(() => {
    if (draft === value) input.current?.blur();
    else setDraft(value);
  }, focused);
  function finish() {
    if (draft !== undefined && draft !== value && !tooLong) commit(draft);
    setDraft(undefined);
  }
  const live = typeof preview === "function", shown = live ? preview(text, focused) : focused ? null : preview;
  const message = tooLong ? t("ICT5S6", { maxLength }) : focused && draft !== value ? undefined : error;
  const field = {
    ref: input, className: "pe-text pe-entry", value: text, placeholder, disabled, spellCheck: !!multiline, autoComplete: "off",
    "aria-label": label, "aria-invalid": !!message || undefined, "aria-errormessage": message ? id : undefined, "aria-describedby": !message && helper ? id : undefined,
    onFocus: () => setDraft(value), onBlur: finish,
    onChange: (event: { currentTarget: { value: string } }) => setDraft(event.currentTarget.value),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" || multiline && event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      input.current?.blur();
    },
  };
  return <div className={cx("pe-field", className, multiline && "is-multiline")} style={style}>
    <div className={cx("pe-control", !!shown && "has-preview", !!message && "is-invalid", !!trailing && "has-trailing")} data-disabled={disabled || undefined}>
      {multiline ? <textarea {...field} rows={1} /> : <input {...field} type="text" />}
      <div className={cx("pe-text pe-sizer", !shown && !text && "is-placeholder")} aria-hidden>{shown || `${text || placeholder}\u200b`}</div>
      {trailing && <div className="pe-trailing">{trailing}</div>}
    </div>
    {message ? <Problem id={id}>{message}</Problem> : helper && <Text id={id} variant="body-xs/normal" color="text-subtle">{helper}</Text>}
  </div>;
}

export function BioField({ label, editLabel, value, placeholder, maxLength, preview, className, error, commit }: Shared & { editLabel: string; preview?: ReactNode }) {
  const [draft, setDraft] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const editing = draft !== undefined;
  const message = (draft ?? value).length > maxLength ? t("ICT5S6", { maxLength }) : error;
  function finish(keep: boolean, refocus: boolean) {
    if (draft === undefined) return;
    if (keep && draft !== value) commit(draft);
    setDraft(undefined);
    if (refocus) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }
  useEscapeLayer(() => finish(false, true), editing);
  return <div className={cx("pe-bio", className, message && "is-invalid")} onBlur={({ currentTarget, relatedTarget }) => {
    if (!currentTarget.contains(relatedTarget) && !currentTarget.querySelector('[aria-expanded="true"][aria-haspopup]')) finish(true, false);
  }}>
    {editing ? <RichInput autoFocus className="pe-bioInput" label={label} placeholder={placeholder} value={draft} onChange={setDraft} onEnter={() => finish(true, true)} /> :
      <div className="pe-bioPreview" onMouseDown={(event) => event.preventDefault()} onClick={() => setDraft(value)}>
        {preview ?? <Text id={`${id}-hint`} variant="body-sm/normal" color="text-muted" className="pe-placeholder">{placeholder}</Text>}
        <button ref={button} type="button" className="hiddenVisually" aria-label={editLabel} aria-expanded={false} aria-describedby={message ? id : preview ? undefined : `${id}-hint`} />
      </div>}
    {message && <Problem id={id}>{message}</Problem>}
  </div>;
}
