import { getLocale, t } from "@/i18n";
import { hourCycle } from "@/i18n/clock";
import { dateFormatter } from "@/i18n/format";
import { timestampFromId } from "./snowflake";

const DAY = 86_400_000;

const LONG_FORMATS: Record<string, string> = {
  LTS: "h:mm:ss A",
  LT: "h:mm A",
  L: "MM/DD/YYYY",
  LL: "MMMM D, YYYY",
  LLL: "MMMM D, YYYY h:mm A",
  LLLL: "dddd, MMMM D, YYYY h:mm A",
};

const DATE_OPTIONS: Record<string, Intl.DateTimeFormatOptions> = {
  L: { day: "2-digit", month: "2-digit", year: "numeric" },
  LL: { dateStyle: "long" },
  LLL: { dateStyle: "long", timeStyle: "short" },
  LLLL: { dateStyle: "full", timeStyle: "short" },
  LT: { timeStyle: "short" },
  LTS: { timeStyle: "medium" },
  MMMM: { month: "long" },
  MMM: { month: "short" },
  dddd: { weekday: "long" },
  ddd: { weekday: "short" },
};

function dateFormat(token: string): Intl.DateTimeFormat {
  return dateFormatter(getLocale(), `m${token}`, DATE_OPTIONS[token]);
}

const pad = (n: number) => String(n).padStart(2, "0");

const TOKENS =
  /\[([^\]]*)]|YYYY|MMMM|MMM|MM|M|dddd|ddd|DD|D|HH|H|hh|h|mm|m|ss|s|A|a|LLLL|LLL|LL|LTS|LT|L/g;

function token(date: Date, t: string): string {
  const h = date.getHours();
  switch (t) {
    case "YYYY":
      return String(date.getFullYear());
    case "MM":
      return pad(date.getMonth() + 1);
    case "M":
      return String(date.getMonth() + 1);
    case "DD":
      return pad(date.getDate());
    case "D":
      return String(date.getDate());
    case "HH":
      return pad(h);
    case "H":
      return String(h);
    case "hh":
      return pad(h % 12 || 12);
    case "h":
      return String(h % 12 || 12);
    case "mm":
      return pad(date.getMinutes());
    case "m":
      return String(date.getMinutes());
    case "ss":
      return pad(date.getSeconds());
    case "s":
      return String(date.getSeconds());
    case "A":
      return h < 12 ? "AM" : "PM";
    case "a":
      return h < 12 ? "am" : "pm";
    default:
      return dateFormat(t).format(date);
  }
}

function expandLong(format: string): string {
  if (getLocale() !== "en-US") return format;
  const h24 = hourCycle === "h23";
  return format.replaceAll(/\[[^\]]*]|LLLL|LLL|LL|LTS|LT|L/g, (m) => {
    if (m.startsWith("[")) return m;
    const f = LONG_FORMATS[m];
    return h24 ? f.replace("h:mm:ss A", "HH:mm:ss").replace("h:mm A", "HH:mm") : f;
  });
}

export function formatDate(date: Date | number | string, format: string): string {
  const d = date instanceof Date ? date : new Date(date);
  return expandLong(format).replaceAll(TOKENS, (m, literal: string | undefined) => literal ?? token(d, m));
}

export const shortMessageAge = (id: string) => shortAge(timestampFromId(id));

export function shortAge(time: number | string, posted = false) {
  const seconds = (Date.now() - new Date(time).getTime()) / 1000;
  const unit = seconds < 3600 ? 60 : seconds < 86400 ? 3600 : 86400;
  const key = unit === 60 ? posted ? "nFt9ck" : "N9M4N1" : unit === 3600 ? posted ? "jzCewe" : "p0KedC" : posted ? "U4I0sw" : "gjK5av";
  if (seconds < 2592000) return t(key, { count: Math.max(1, Math.floor(seconds / unit)) });
  return seconds < 31104000 ? t(posted ? "nBNJ/L" : "kHo4Or") : formatDate(time, "LL");
}

export const localTime = (time: Date | string | number) => formatDate(time, "YYYY-MM-DD[T]HH:mm");

export function localInstant(value: string, original?: string | null) {
  if (original && value === localTime(original)) return original;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && localTime(ms) === value ? new Date(ms).toISOString() : null;
}

function startOfDayUTC(ms: number): number {
  const local = ms - new Date(ms).getTimezoneOffset() * 60_000;
  return DAY * Math.floor(local / DAY);
}

export function dayDifference(a: Date | number, b: Date | number): number {
  return Math.floor((startOfDayUTC(Number(a)) - startOfDayUTC(Number(b))) / DAY);
}

export function isSameDay(a: Date | number, b: Date | number): boolean {
  return dayDifference(a, b) === 0;
}

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

function relativeFormat(numeric: "auto" | "always"): Intl.RelativeTimeFormat {
  const locale = getLocale();
  const key = `${locale}|${numeric}`;
  let f = relativeFormats.get(key);
  if (!f) {
    f = new Intl.RelativeTimeFormat(locale, { numeric });
    relativeFormats.set(key, f);
  }
  return f;
}

function calendarDay(date: Date, diff: number): string {
  if (getLocale() === "en-US") {
    const day = diff < 0 ? "Yesterday" : diff === 0 ? "Today" : "Tomorrow";
    return `${day} at ${formatDate(date, "LT")}`;
  }
  const day = relativeFormat("auto").format(diff, "day");
  const combined = dateFormat("LLL").format(date);
  const absolute = dateFormat("LL").format(date);
  return combined.includes(absolute) ? combined.replace(absolute, day) : `${day} ${dateFormat("LT").format(date)}`;
}

export function calendarFormat(date: Date | number | string, now = Date.now()): string {
  const d = date instanceof Date ? date : new Date(date);
  const diff = dayDifference(d, now);
  if (diff < -1 || diff >= 2) return formatDate(d, "LLL");
  return calendarDay(d, diff);
}

export function messageTimestamp(date: Date | number | string, now = Date.now()): string {
  const d = date instanceof Date ? date : new Date(date);
  const diff = dayDifference(d, now);
  if (diff < -1) return formatDate(d, "L LT");
  if (diff === 0) return formatDate(d, "LT");
  if (diff >= 2) return formatDate(d, "L");
  return calendarDay(d, diff);
}

export function shortCalendarTimestamp(value: string | number, now = Date.now()): string | undefined {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return undefined;
  const diff = dayDifference(date, now);
  if (diff === 0) return formatDate(date, "LT");
  if (diff === -1) return calendarDay(date, diff);
  return formatDate(date, diff > -7 ? "dddd" : "L");
}

export function compactTimestamp(date: Date | number | string): string {
  return formatDate(date, "LT");
}

export function fullTimestamp(date: Date | number | string): string {
  return formatDate(date, "LLLL");
}

export function dayDivider(date: Date | number | string): string {
  return formatDate(date, "LL");
}

type DurationUnit = "second" | "minute" | "hour" | "day" | "month" | "year";
const durationFormats = new Map<string, Intl.NumberFormat>();

function duration(value: number, unit: DurationUnit, direction: -1 | 0 | 1): string {
  const locale = getLocale();
  if (locale === "en-US") {
    const text = unit === "second" ? "a few seconds"
      : value === 1 ? `${unit === "hour" ? "an" : "a"} ${unit}`
      : `${value} ${unit}s`;
    return direction === 0 ? text : direction > 0 ? `in ${text}` : `${text} ago`;
  }
  if (direction !== 0) return relativeFormat("always").format(direction * value, unit);
  const key = `${locale}|${unit}`;
  let f = durationFormats.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" });
    durationFormats.set(key, f);
  }
  return f.format(value);
}

function humanize(seconds: number, direction: -1 | 0 | 1): string {
  const s = Math.round(Math.abs(seconds));
  if (s < 60) return duration(s, "second", direction);
  const m = Math.round(s / 60);
  if (m < 60) return duration(m, "minute", direction);
  const h = Math.round(m / 60);
  if (h < 22) return duration(h, "hour", direction);
  const d = Math.round(h / 24);
  if (d < 26) return duration(d, "day", direction);
  const months = Math.round(d / 30.4375);
  if (months < 11) return duration(months, "month", direction);
  return duration(Math.round(d / 365.25), "year", direction);
}

export function relativeText(seconds: number): string {
  return humanize(seconds, 0);
}

export function relativeTime(date: Date | number | string, now = Date.now()): string {
  const d = date instanceof Date ? date.getTime() : new Date(date).getTime();
  const seconds = (d - now) / 1000;
  return humanize(seconds, seconds > 0 ? 1 : -1);
}

const ELAPSED_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * DAY], ["month", 30 * DAY], ["week", 7 * DAY],
  ["day", DAY], ["hour", 3_600_000], ["minute", 60_000],
];

export function formatElapsed(instant: number | string, now = Date.now()): string {
  const elapsedFormat = relativeFormat("auto");
  const diff = (typeof instant === "string" ? Date.parse(instant) : instant) - now;
  for (const [unit, size] of ELAPSED_UNITS) {
    if (Math.abs(diff) >= size) return elapsedFormat.format(Math.round(diff / size), unit);
  }
  return elapsedFormat.format(Math.round(diff / 1000), "second");
}

export const TIMESTAMP_STYLES: Record<string, (d: Date) => string> = {
  t: (d) => formatDate(d, "LT"),
  T: (d) => formatDate(d, "LTS"),
  d: (d) => formatDate(d, "L"),
  D: (d) => formatDate(d, "LL"),
  f: (d) => formatDate(d, "LLL"),
  F: (d) => formatDate(d, "LLLL"),
  s: (d) => formatDate(d, "L LT"),
  S: (d) => formatDate(d, "L LTS"),
  R: (d) => relativeTime(d),
};
