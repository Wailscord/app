import { useRef, type ReactNode, type KeyboardEvent } from "react";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import "./assignmentPicker.css";

export interface SearchTag {
  id: string;
  name: string;
  icon?: ReactNode;
}

interface Props {
  tags: SearchTag[];
  query: string;
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  label?: string;
  id?: string;
  onSubmit?(): void;
  combobox?: { controls: string; active?: string; onKeyDown(event: KeyboardEvent): void };
  onQuery(query: string): void;
  onRemove(id: string): void;
}

export function TagSearch({ tags, query, placeholder, disabled, autoFocus = true, maxLength, label = placeholder, id, onSubmit, combobox, onQuery, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="assignmentInput scroller-base scroller-none" data-disabled={disabled || undefined} onClick={() => input.current?.focus()}>
    {tags.map(({ id, name, icon }) => <button key={id} type="button" className="wc-focus-ring" disabled={disabled} aria-label={`${t("N86XcP")} ${name}`} aria-description={t("/Y7vRd")}
      onClick={() => onRemove(id)} onKeyDown={(event) => { if (event.key === "Delete" || event.key === "Backspace") onRemove(id); }}>
      <span className="assignmentTarget">{icon}{name}</span><XSmallIcon size="custom" width={12} height={12} />
    </button>)}
    <input ref={input} id={id} type="text" role={combobox ? "combobox" : onSubmit ? undefined : "searchbox"} aria-expanded={combobox ? true : undefined}
      aria-controls={combobox?.controls} aria-activedescendant={combobox?.active} autoFocus={autoFocus} maxLength={maxLength} autoComplete="off" spellCheck={false} disabled={disabled} value={query} aria-label={label} onBlur={onSubmit}
      placeholder={placeholder} onChange={(event) => onQuery(event.currentTarget.value)} onKeyDown={(event) => {
        combobox?.onKeyDown(event);
        if (onSubmit && !event.nativeEvent.isComposing && (event.key === "Enter" || event.key === ",")) {
          event.preventDefault();
          onSubmit();
          return;
        }
        const last = tags.at(-1);
        if (event.key !== "Backspace" || query || !last || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onRemove(last.id);
      }} />
  </div>;
}
