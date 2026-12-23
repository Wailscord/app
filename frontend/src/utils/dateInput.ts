import { getLocale, t, type MessageKey } from "@/i18n";

interface Parsed {
  date: Date;
  known: { time?: boolean; second?: boolean; weekday?: boolean; day?: boolean; year?: boolean };
}

export interface TimestampChoice {
  timestamp: string;
  format: string;
  description?: string;
  divider?: boolean;
}

type Unit = "second" | "minute" | "hour" | "day" | "week" | "month" | "year";
const units: Record<string, Unit> = {
  s: "second", sec: "second", second: "second", m: "minute", min: "minute", minute: "minute", h: "hour", hr: "hour", hour: "hour",
  d: "day", day: "day", w: "week", week: "week", mo: "month", month: "month", y: "year", yr: "year", year: "year",
};
const amounts: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

function shift(date: Date, amount: number, unit: Unit) {
  const next = new Date(date);
  switch (unit) {
    case "second": next.setTime(next.getTime() + amount * 1000); break;
    case "minute": next.setTime(next.getTime() + amount * 60_000); break;
    case "hour": next.setTime(next.getTime() + amount * 3_600_000); break;
    case "day": next.setDate(next.getDate() + amount); break;
    case "week": next.setDate(next.getDate() + amount * 7); break;
    default: {
      const day = next.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth() + amount * (unit === "year" ? 12 : 1));
      next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
    }
  }
  return next;
}

const lower = (text: string) => text.toLocaleLowerCase(getLocale()).replaceAll(/\s+/g, " ");
let phraseLocale: string | undefined, phraseList: { pattern: RegExp; unit: Unit; sign: number }[] = [];

function phrases() {
  if (phraseLocale === getLocale()) return phraseList;
  phraseLocale = getLocale();
  const found = new Map<string, { pattern: RegExp; unit: Unit; sign: number }>();
  for (const style of ["long", "short"] as const) {
    const format = new Intl.RelativeTimeFormat(phraseLocale, { style });
    for (const unit of ["second", "minute", "hour", "day", "week", "month", "year"] as const) for (const sign of [1, -1]) for (const amount of [1, 2, 5]) {
      const text = lower(format.formatToParts(sign * amount, unit).map((part) => part.type === "integer" ? "\0" : part.value).join(""));
      if (!text.includes("\0")) continue;
      const [before, after] = text.split("\0").map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      found.set(text, { pattern: new RegExp(`^${before.trim()} ?(\\d+) ?${after.trim()}$`), unit, sign });
    }
  }
  return phraseList = [...found.values()];
}

function connector() {
  const parts = new Intl.DateTimeFormat(getLocale(), { dateStyle: "long", timeStyle: "short" }).formatToParts(new Date(2026, 1, 1));
  const hour = parts.findIndex((part) => part.type === "hour" || part.type === "dayPeriod");
  return lower(parts[hour - 1]?.value ?? "").replaceAll(/[\s,]/g, "");
}

function names(kind: "month" | "weekday") {
  const found = new Map<string, number>();
  const count = kind === "month" ? 12 : 7;
  for (const locale of new Set(["en-US", getLocale()])) for (const width of ["long", "short"] as const) {
    const format = new Intl.DateTimeFormat(locale, { [kind]: width });
    for (let i = 0; i < count; i++) {
      const date = kind === "month" ? new Date(2026, i, 1) : new Date(2026, 1, 1 + i);
      found.set(format.format(date).toLocaleLowerCase().replace(/\.$/, ""), i);
      if (kind === "weekday") continue;
      const inDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: width }).formatToParts(date).find((part) => part.type === "month");
      if (inDate) found.set(inDate.value.toLocaleLowerCase().replace(/\.$/, ""), i);
    }
  }
  return found;
}

function relative(text: string, now: Date): Parsed | null {
  if (text === "now") return { date: now, known: { time: true, second: true, day: true, year: true } };
  for (const { pattern, unit, sign } of phrases()) {
    const amount = pattern.exec(text)?.[1];
    if (amount) return moved(now, sign * Number(amount), unit);
  }
  const match = /^(?:in )?(\d+(?:\.\d+)?|[a-z]+) ?([a-z]+?)s?( ago| from now| later)?$/.exec(text);
  if (!match || text.startsWith("in ") === !!match[3]) return null;
  const amount = Number(amounts[match[1]] ?? match[1]);
  const unit = units[match[2]];
  if (!unit || !Number.isFinite(amount)) return null;
  return moved(now, match[3] === " ago" ? -amount : amount, unit);
}

function moved(now: Date, amount: number, unit: Unit): Parsed | null {
  const clock = unit === "second" || unit === "minute" || unit === "hour";
  if (!clock && !Number.isInteger(amount)) return null;
  const date = shift(now, amount, unit);
  return Number.isFinite(date.getTime()) ? { date, known: { time: clock, second: clock, day: true, year: true } } : null;
}

function readTime(text: string): { hour: number; minute: number; second?: number } | null {
  if (text === "noon") return { hour: 12, minute: 0 };
  if (text === "midnight") return { hour: 0, minute: 0 };
  const match = /^(\d{1,2})(?:(?:[:.]([0-5]?\d)?(?:[:.]([0-5]\d))?)|([0-5]\d))? ?([ap])?\.?(?:m\.?)?$/.exec(text);
  if (!match || /m\.?$/.test(text) && !match[5]) return null;
  const minute = Number(match[2] ?? match[4] ?? 0);
  let hour = Number(match[1]);
  if (match[5]) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (match[5] === "p" ? 12 : 0);
  }
  return hour > 23 ? null : { hour, minute, second: match[3] == null ? undefined : Number(match[3]) };
}

function calendar(year: number, month: number, day: number, known: Parsed["known"]): Parsed | null {
  const date = new Date(year, month, day, 12);
  return date.getMonth() === month && date.getDate() === day ? { date, known } : null;
}

function yearFor(month: number, day: number, now: Date) {
  const year = now.getFullYear();
  const distance = (value: number) => Math.abs(new Date(value, month, day).getTime() - now.getTime());
  return [year - 1, year, year + 1].reduce((best, value) => distance(value) < distance(best) ? value : best);
}

function dated(month: number | undefined, day: string, year: string | undefined, now: Date) {
  if (month == null || month < 0 || month > 11) return null;
  const value = year == null ? yearFor(month, Number(day), now) : year.length === 2 ? 2000 + Number(year) : Number(year);
  return calendar(value, month, Number(day), { day: true, year: year != null });
}

function dayFirst() {
  const parts = new Intl.DateTimeFormat(getLocale(), { day: "numeric", month: "numeric" }).formatToParts(new Date(2026, 0, 2));
  return parts.findIndex((p) => p.type === "day") < parts.findIndex((p) => p.type === "month");
}

function weekday(text: string, now: Date): Parsed | null {
  const match = /^(?:(this|next|last) )?(.+)$/.exec(text);
  const day = match && names("weekday").get(match[2]);
  if (!match || day == null) return null;
  const offset = day - now.getDay();
  let days = offset > 3 ? offset - 7 : offset < -3 ? offset + 7 : offset;
  if (match[1] === "this") days = offset;
  else if (match[1] === "next") days = offset + 7;
  else if (match[1] === "last") days = offset < 0 ? offset : offset - 7;
  const date = shift(now, days, "day");
  date.setHours(12, 0, 0, 0);
  return { date, known: { weekday: true } };
}

function nearbyDay(text: string) {
  const english = ["yesterday", "today", "tomorrow"].indexOf(text);
  if (english >= 0) return english - 1;
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: "auto" });
  return [-2, -1, 0, 1, 2].find((days) => format.format(days, "day").toLocaleLowerCase() === text);
}

function readDate(text: string, now: Date): Parsed | null {
  const near = nearbyDay(text);
  if (near != null) return { date: shift(now, near, "day"), known: { day: true, year: true } };
  const period = /^(next|last) (week|month|year)$/.exec(text);
  if (period) return { date: shift(now, period[1] === "next" ? 1 : -1, units[period[2]]), known: { day: true, year: true } };
  const iso = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(text);
  if (iso) return calendar(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), { day: true, year: true });
  const numeric = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?$/.exec(text);
  if (numeric) {
    const [month, day] = dayFirst() ? [numeric[2], numeric[1]] : [numeric[1], numeric[2]];
    return dated(Number(month) - 1, day, numeric[3], now);
  }
  const months = names("month");
  const first = /^(\p{L}+)\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/u.exec(text);
  if (first) return dated(months.get(first[1]), first[2], first[3], now);
  const second = /^(\d{1,2})(?:st|nd|rd|th|\.)?(?: of)? (\p{L}+)\.?(?:,? (\d{4}))?$/u.exec(text);
  if (second) return dated(months.get(second[2]), second[1], second[3], now);
  return weekday(text, now);
}

export function parseDateInput(input: string, now = new Date()): Parsed | null {
  const text = input.trim().toLocaleLowerCase().replaceAll(/\s+/g, " ");
  if (!text) return null;
  const rough = relative(text, now);
  if (rough) return rough;
  const clock = readTime(text);
  if (clock) return withTime({ date: now, known: {} }, clock);
  const day = readDate(text, now);
  if (day) return day;
  const joint = connector();
  for (let at = text.indexOf(" "); at > 0; at = text.indexOf(" ", at + 1)) {
    const left = text.slice(0, at).replace(/,$/, ""), rest = text.slice(at + 1);
    const right = joint && rest.startsWith(`${joint} `) ? rest.slice(joint.length + 1) : rest.replace(/^(?:at|@) ?/, "");
    const before = readDate(left.replace(/ at$/, ""), now), after = before && readTime(right);
    if (before && after) return withTime(before, after);
    const time = readTime(left), date = time && readDate(right.replace(/^on /, ""), now);
    if (time && date) return withTime(date, time);
  }
  return null;
}

function withTime({ date, known }: Parsed, time: NonNullable<ReturnType<typeof readTime>>): Parsed {
  const next = new Date(date);
  next.setHours(time.hour, time.minute, time.second ?? 0, 0);
  return { date: next, known: { ...known, time: true, second: time.second != null } };
}

type Period = { unit: Unit; previous: MessageKey; current: MessageKey; next: MessageKey };
const periods = {
  day: { unit: "day", previous: "ZdDLO0", current: "mbs4NX", next: "EqnX/z" },
  week: { unit: "week", previous: "4uTwgO", current: "6YiNaP", next: "HE4jqH" },
  year: { unit: "year", previous: "R7VMEE", current: "U8lK/J", next: "OppVVE" },
} satisfies Record<string, Period>;

function samePeriod(a: Date, b: Date, unit: Unit) {
  if (unit === "year") return a.getFullYear() === b.getFullYear();
  const start = (date: Date) => {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (unit === "week") day.setDate(day.getDate() - day.getDay());
    return day.getTime();
  };
  return start(a) === start(b);
}

const seconds = (date: Date) => String(Math.floor(date.getTime() / 1000));

export function timestampChoices(text: string, now = new Date()): TimestampChoice[] {
  const parsed = text.trim() ? parseDateInput(text, now) : { date: now, known: { time: true, second: true, day: true, year: true } };
  if (!parsed) return [];
  const { known } = parsed;
  const date = known.time ? parsed.date : new Date(Math.round(parsed.date.getTime() / 900_000) * 900_000);
  const short = known.second ? "S" : "s";
  const choices: TimestampChoice[] = [];
  let period: Period | undefined;
  if (known.day) period = known.year ? undefined : periods.year;
  else if (known.weekday) period = periods.week;
  else {
    choices.push({ timestamp: seconds(date), format: known.second ? "T" : "t", description: t("yHv4oJ") });
    period = periods.day;
  }
  let label: MessageKey | undefined, other: MessageKey | undefined;
  if (period && samePeriod(date, now, period.unit)) {
    label = period.current;
    if (date <= now) other = period.next;
  } else if (period && samePeriod(date, shift(now, -1, period.unit), period.unit)) {
    label = period.previous;
    other = period.current;
  }
  const group = (value: Date, name?: MessageKey) => [short, "f", "F", "R"].forEach((format, i) => choices.push({
    timestamp: seconds(value), format, description: i || !name ? undefined : t(name), divider: !i && choices.length > 0,
  }));
  if (period && other) group(shift(date, 1, period.unit), other);
  group(date, label);
  return choices;
}
