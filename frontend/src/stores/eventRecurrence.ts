import { RRule, Weekday } from "rrule";
import { DISCORD_EPOCH, idFromTimestamp, snowflake, timestampFromId } from "@/utils/snowflake";
import type { ScheduledEvent } from "./events";

export type Repeat = "none" | "weekly" | "biweekly" | "monthly" | "yearly" | "daily" | "weekdays" | "weekends";

export interface RecurrenceRule {
  start: string;
  end?: string | null;
  frequency: number;
  interval: number;
  by_weekday?: number[] | null;
  by_n_weekday?: { day: number; n: number }[] | null;
  by_month?: number[] | null;
  by_month_day?: number[] | null;
  by_year_day?: number[] | null;
  count?: number | null;
}

export interface EventException {
  guild_id: string;
  event_id: string;
  event_exception_id: string;
  scheduled_start_time?: string | null;
  scheduled_end_time?: string | null;
  is_canceled: boolean;
}

function repeatDays(date: Date, weekends: boolean) {
  const shift = (date.getUTCDay() - date.getDay() + 7) % 7;
  return (weekends ? [5, 6] : [0, 1, 2, 3, 4]).map((day) => (day + shift) % 7);
}

export function makeRule(repeat: Repeat, start: string): RecurrenceRule | null {
  if (repeat === "none") return null;
  const dtstart = new Date(start);
  dtstart.setUTCMilliseconds(0);
  const freq = repeat === "weekly" || repeat === "biweekly" ? RRule.WEEKLY : repeat === "monthly" ? RRule.MONTHLY :
    repeat === "yearly" ? RRule.YEARLY : RRule.DAILY;
  const byweekday = repeat === "monthly" ? [new Weekday((dtstart.getUTCDay() + 6) % 7, Math.ceil(dtstart.getUTCDate() / 7))] :
    repeat === "weekdays" || repeat === "weekends" ? repeatDays(dtstart, repeat === "weekends") : null;
  const { options } = new RRule({ dtstart, freq, byweekday, interval: repeat === "biweekly" ? 2 : 1 }, true);
  return {
    start: dtstart.toISOString(), frequency: freq, interval: options.interval, by_weekday: options.byweekday,
    by_n_weekday: options.bynweekday?.map(([day, n]) => ({ day, n })), by_month: options.bymonth,
    by_month_day: options.bymonthday.length ? options.bymonthday : null, by_year_day: options.byyearday, count: options.count,
  };
}

export function repeatFor(rule?: RecurrenceRule | null): Repeat {
  if (!rule) return "none";
  switch (rule.frequency) {
    case RRule.WEEKLY: return rule.interval === 2 ? "biweekly" : rule.interval === 1 ? "weekly" : "none";
    case RRule.YEARLY: return "yearly";
    case RRule.MONTHLY: return "monthly";
    case RRule.DAILY:
      if (!rule.by_weekday?.length) return "daily";
      for (const repeat of ["weekdays", "weekends"] as const) {
        const days = repeatDays(new Date(rule.start), repeat === "weekends");
        if (rule.by_weekday.length === days.length && days.every((day) => rule.by_weekday?.includes(day))) return repeat;
      }
  }
  return "none";
}

const schedules = new WeakMap<RecurrenceRule, RRule>();
function schedule(rule: RecurrenceRule) {
  const cached = schedules.get(rule);
  if (cached) return cached;
  const start = new Date(rule.start);
  const until = rule.end == null ? null : new Date(rule.end);
  if (!(start.getTime() >= DISCORD_EPOCH) || (until && !(until >= start)) || ![0, 1, 2, 3].includes(rule.frequency) ||
    !Number.isSafeInteger(rule.interval) || rule.interval < 1 || rule.by_n_weekday?.some(({ n }) => !n)) return;
  start.setUTCMilliseconds(0);
  const result = new RRule({
    dtstart: start, until, freq: rule.frequency, interval: rule.interval, count: rule.count ?? null,
    byweekday: rule.by_weekday ?? rule.by_n_weekday?.map(({ day, n }) => new Weekday(day, n)) ?? null,
    bymonth: rule.by_month ?? null, bymonthday: rule.by_month_day ?? null, byyearday: rule.by_year_day ?? null,
  }, true);
  schedules.set(rule, result);
  return result;
}

export const recurrenceText = (rule?: RecurrenceRule | null) => rule ? schedule(rule)?.toString() : undefined;

export function currentOccurrenceId(event: ScheduledEvent) {
  if (!event.recurrence_rule) return;
  const start = Date.parse(event.scheduled_start_time);
  if (Number.isFinite(start)) return idFromTimestamp(Math.floor(start / 1000) * 1000);
}

function resolve(event: ScheduledEvent, id: string, ms: number) {
  const exception = event.guild_scheduled_event_exceptions?.find((item) => item.event_exception_id === id);
  const originalStart = new Date(ms).toISOString();
  const originalEnd = event.scheduled_end_time == null ? null :
    new Date(ms + Date.parse(event.scheduled_end_time) - Date.parse(event.scheduled_start_time)).toISOString();
  return {
    id, originalStart, originalEnd, exception, canceled: exception?.is_canceled === true,
    start: exception?.scheduled_start_time ?? originalStart, end: exception?.scheduled_end_time ?? originalEnd,
  };
}

export type Occurrence = ReturnType<typeof resolve>;

export function occurrenceFor(event: ScheduledEvent, id: string): Occurrence | undefined {
  if (!event.recurrence_rule || !snowflake(id)) return;
  const ms = timestampFromId(id);
  if (ms % 1000 !== 0 || idFromTimestamp(ms) !== id) return;
  const date = new Date(ms);
  if (!schedule(event.recurrence_rule)?.between(date, date, true).length) return;
  return resolve(event, id, ms);
}

export function eventStartAt(event: ScheduledEvent): number | undefined {
  const id = currentOccurrenceId(event);
  if (!id) return Date.parse(event.scheduled_start_time);
  const date = occurrenceFor(event, id);
  if (date && !date.canceled) return Date.parse(date.start);
}

export function upcomingDates(event: ScheduledEvent, limit: number, now = Date.now()) {
  const start = Math.floor(Date.parse(event.scheduled_start_time) / 1000) * 1000;
  const horizon = new Date(now);
  horizon.setFullYear(horizon.getFullYear() + 4);
  const rule = event.recurrence_rule && schedule(event.recurrence_rule);
  const dates = rule?.between(new Date(Math.max(now, start)), horizon, true, (_, i) => i <= limit) ?? [];
  const more = dates.length > limit;
  if (more) dates.pop();
  return { more, dates: dates.map((date) => resolve(event, idFromTimestamp(+date), +date)) };
}
