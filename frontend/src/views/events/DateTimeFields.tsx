import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Field, InputWrapper, Popout, Text, useFieldIds } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { getLocale, t } from "@/i18n";
import { CalendarIcon, ChevronSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";
import { formatDate, localTime } from "@/utils/dates";
import "./dateTimeFields.css";

const WEEK = 7;
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -WEEK, ArrowDown: WEEK };
const dayOf = (date: Date) => localTime(date).slice(0, 10);
const fromDay = (day: string) => new Date(`${day}T00:00`);

function firstWeekday() {
  const locale = new Intl.Locale(getLocale()) as Intl.Locale & { getWeekInfo?(): { firstDay: number } };
  return (locale.getWeekInfo?.().firstDay ?? WEEK) % WEEK;
}

function monthDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() - firstWeekday() + WEEK) % WEEK;
  return Array.from({ length: 6 * WEEK }, (_, index) => new Date(first.getFullYear(), first.getMonth(), 1 - offset + index));
}

function initialDay(min?: string, max?: string) {
  const today = dayOf(new Date());
  return min && today < min ? min : max && today > max ? max : today;
}

interface CalendarProps {
  value: string;
  min?: string;
  max?: string;
  autoFocus?: boolean;
  onSelect(day: string): void;
}

export function Calendar({ value, min, max, autoFocus = true, onSelect }: CalendarProps) {
  const grid = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(() => Number.isFinite(+fromDay(value)) ? value : initialDay(min, max));
  const month = fromDay(cursor), days = monthDays(month);
  const allowed = (day: string) => (!min || day >= min) && (!max || day <= max);
  useEffect(() => {
    const days = grid.current;
    if (autoFocus || days?.contains(document.activeElement)) days?.querySelector<HTMLElement>("[tabindex='0']")?.focus();
  }, [autoFocus, cursor]);
  function turn(months: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + months, 1);
    setCursor(dayOf(next));
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = STEPS[event.key];
    if (event.key === "PageUp" || event.key === "PageDown") turn(event.key === "PageUp" ? -1 : 1);
    else if (step) {
      const next = new Date(month);
      next.setDate(next.getDate() + step);
      if (allowed(dayOf(next))) setCursor(dayOf(next));
    } else return;
    event.preventDefault();
  }
  const previous = days.findLast((day) => +day < +new Date(month.getFullYear(), month.getMonth(), 1)) ?? new Date(month.getFullYear(), month.getMonth(), 0);
  const following = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  return <div className="calendarPicker">
    <div className="calendarMonth">
      <button type="button" className="wc-focus-ring" aria-label={t("13/7kX")} disabled={!!min && dayOf(previous) < min} onClick={() => turn(-1)}><ChevronSmallLeftIcon size="sm" /></button>
      <span aria-live="polite">{formatDate(month, "MMMM YYYY")}</span>
      <button type="button" className="wc-focus-ring" aria-label={t("PDTjLN")} disabled={!!max && dayOf(following) > max} onClick={() => turn(1)}><ChevronSmallRightIcon size="sm" /></button>
    </div>
    <div className="calendarWeekdays" aria-hidden="true">{days.slice(0, WEEK).map((day) => <span key={+day}>{formatDate(day, "ddd").slice(0, 2)}</span>)}</div>
    <div ref={grid} className="calendarDays" role="group" aria-label={formatDate(month, "MMMM YYYY")} onKeyDown={onKeyDown}>
      {days.map((date) => {
        const day = dayOf(date);
        return <button key={day} type="button" tabIndex={day === cursor ? 0 : -1} aria-pressed={day === value} aria-label={formatDate(date, "LLLL").replace(/ [^ ]*$/, "")}
          data-outside={date.getMonth() !== month.getMonth() || undefined} disabled={!allowed(day)} onClick={() => onSelect(day)}>{date.getDate()}</button>;
      })}
    </div>
  </div>;
}

interface FieldProps {
  label: string;
  hideLabel?: boolean;
  error?: string;
  value: string;
  required?: boolean;
  disabled?: boolean;
  onChange(value: string): void;
}

export function DateField({ label, hideLabel, error, value, required, disabled, min, max, onChange }: FieldProps & Pick<CalendarProps, "min" | "max">) {
  const ids = useFieldIds();
  return <Field ids={ids} label={hideLabel ? undefined : label} error={error} required={required} disabled={disabled}>
    <Popout position="bottom" align="left" renderPopout={({ closePopout }) => <Calendar value={value} min={min} max={max}
      onSelect={(day) => { onChange(day); closePopout(); }} />}>
      <button id={ids.controlId} type="button" className="dateField wc-focus-ring" disabled={disabled} aria-haspopup="dialog" aria-label={hideLabel ? label : undefined}>
        <InputWrapper disabled={disabled}>
          <Text tag="span" variant="body-md/normal">{value && formatDate(fromDay(value), "MMM D, YYYY")}</Text><CalendarIcon size="sm" />
        </InputWrapper>
      </button>
    </Popout>
  </Field>;
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const timeLabel = (time: string) => formatDate(`2021-04-12T${time}`, time.length > 5 ? "LTS" : "LT");

export function typedTimes(query: string, seconds = false): string[] {
  const match = /^(\d{1,2})(?:[:.]?(\d{2}))?(?:[:.](\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(query.trim());
  if (!match) return [];
  const hour = Number(match[1]), minute = Number(match[2] ?? 0), second = match[3] ?? "00", half = match[4]?.toLowerCase();
  const at = (minutes: number) => clock(minutes) + (seconds ? `:${second}` : "");
  if (hour > 23 || minute > 59 || Number(second) > 59 || half && (hour < 1 || hour > 12)) return [];
  if (half) return [at((hour % 12 + (half === "p" ? 12 : 0)) * 60 + minute)];
  return hour > 0 && hour < 12 ? [at(hour * 60 + minute), at((hour + 12) * 60 + minute)] : [at(hour * 60 + minute)];
}

function preferredTimes(value: string, query: string, seconds: boolean) {
  const typed = typedTimes(query, seconds);
  return typed.length > 1 && typed[0] < value && typed[1] >= value ? [typed[1], typed[0]] : typed;
}

function timeOptions(value: string, query: string, interval: number, seconds: boolean) {
  const times = new Set(Array.from({ length: 1440 / interval }, (_, index) => clock(index * interval) + (seconds ? ":00" : "")));
  if (value) times.add(value);
  const typed = preferredTimes(value, query, seconds), search = query.trim().toLowerCase();
  const rest = [...times].sort().filter((time) => !typed.includes(time) && timeLabel(time).toLowerCase().includes(search));
  return [...typed, ...rest].map((time) => ({ value: time, label: timeLabel(time) }));
}

export function TimeField({ label, hideLabel, error, value, required, disabled, interval = 15, seconds = false, onChange }: FieldProps & { interval?: number; seconds?: boolean }) {
  const ids = useFieldIds();
  const typed = useRef("");
  function commit() {
    const [time] = preferredTimes(value, typed.current, seconds);
    typed.current = "";
    if (time) onChange(time);
  }
  return <Field ids={ids} label={hideLabel ? undefined : label} error={error} required={required} disabled={disabled}>
    <div onBlurCapture={commit}>
      <SearchableSelect label={label} value={value} text={value && timeLabel(value)} disabled={disabled} onChange={onChange} onQueryChange={(query) => { typed.current = query; }}
        options={(query) => timeOptions(value, query, interval, seconds)} />
    </div>
  </Field>;
}
