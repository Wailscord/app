import { useLayoutEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { Field, Select, useFieldIds } from "@/components/common";
import { t, useLocale } from "@/i18n";
import { birthdayOptions, type Birthday, type BirthdayPart } from "@/views/familyCenter/birthday";
import "./birthday.css";

const partLabels = { day: "Voklre", month: "UDlN8W", year: "ZWr5WA" } as const;

interface BirthdayFieldsProps {
  label?: string;
  value: Birthday;
  error?: string;
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  change: (value: Birthday) => void;
  complete?: () => void;
}

export function BirthdayFields({ label, value, error, disabled = false, required, autoFocus = false, change, complete }: BirthdayFieldsProps) {
  const locale = useLocale(), ids = useFieldIds(), year = new Date().getFullYear();
  const options = useMemo(() => birthdayOptions(locale, year), [locale, year]);
  const fields = useRef<HTMLDivElement>(null), next = useRef<number | null>(autoFocus ? 0 : null);
  const search = useRef({ prefix: "", expires: 0 });
  useLayoutEffect(() => {
    if (next.current == null || disabled) return;
    if (next.current === options.order.length) complete?.();
    else fields.current?.querySelectorAll<HTMLButtonElement>("[role=combobox]")[next.current]?.focus();
    next.current = null;
  });
  function typeahead(event: KeyboardEvent, part: BirthdayPart) {
    if (event.altKey || event.ctrlKey || event.metaKey || !/^[\p{L}0-9]$/u.test(event.key)) return;
    const now = Date.now();
    const prefix = (now < search.current.expires ? search.current.prefix : "") + event.key.toLocaleLowerCase(locale);
    search.current = { prefix, expires: now + 1000 };
    const match = options[part].find(({ label }) => label.toLocaleLowerCase(locale).startsWith(prefix));
    if (match) change({ ...value, [part]: match.value });
  }
  return <Field ids={ids} label={label ?? t("xNpFJ6")} error={error} required={required} disabled={disabled}>
    <div ref={fields} id={ids.controlId} className="birthdayFields" role="group" aria-labelledby={ids.labelId} aria-describedby={error ? ids.errorId : undefined}>
      {options.order.map((part, index) => {
        const label = t(partLabels[part]);
        return <div key={part} className={`birthday-${part}`} onFocus={() => { search.current.expires = 0; }} onKeyDown={(event) => typeahead(event, part)}>
          <Select aria-label={label} placeholder={label} disabled={disabled} position="top" maxVisibleItems={6}
            options={options[part]} value={value[part]} onChange={(v) => {
              next.current = index + 1;
              change({ ...value, [part]: v });
            }} />
        </div>;
      })}
    </div>
  </Field>;
}
