export interface RestrictedTime { hours: number; minutes: number }
export interface RestrictedScheduleRule {
  rule_id: string;
  label: string;
  start_time?: RestrictedTime | null;
  end_time?: RestrictedTime | null;
  days: number[];
  enabled: boolean;
}
export interface RestrictedSchedule { rules: RestrictedScheduleRule[] }
export interface RestrictedStart { rule: RestrictedScheduleRule; startAt: number; minutesUntil: number }

export function normalizeRestrictedSchedule(value: unknown): RestrictedSchedule | null {
  if (value == null || typeof value !== "object" || !("rules" in value) || !Array.isArray(value.rules)) return null;
  return { rules: value.rules.filter((rule): rule is RestrictedScheduleRule =>
    rule != null && typeof rule === "object" && typeof rule.rule_id === "string" && Array.isArray(rule.days) && typeof rule.enabled === "boolean") };
}

const minutes = (time: RestrictedTime) => time.hours * 60 + time.minutes;
const nativeDay = (date: Date) => date.getDay() || 7;

function activeAt(rule: RestrictedScheduleRule, day: number, minute: number): boolean {
  if (!rule.enabled || rule.start_time == null || rule.end_time == null || rule.days.length === 0) return false;
  const start = minutes(rule.start_time), end = minutes(rule.end_time);
  if (start <= end) return rule.days.includes(day) && minute >= start && minute < end;
  return (rule.days.includes(day) && minute >= start) || (rule.days.includes(day === 1 ? 7 : day - 1) && minute < end);
}

export function isInRestrictedHours(schedule: RestrictedSchedule | null | undefined, now = new Date()): boolean {
  const minute = now.getHours() * 60 + now.getMinutes();
  return schedule?.rules.some((rule) => activeAt(rule, nativeDay(now), minute)) ?? false;
}

function localTime(now: Date, dayOffset: number, minute: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, Math.floor(minute / 60), minute % 60).getTime();
}

function futureLocalTime(now: Date, dayOffset: number, minute: number): number | null {
  const local = new Date(localTime(now, dayOffset, minute));
  const timestamp = local.getTime();
  if (timestamp > now.getTime()) return timestamp;
  if (now.getTime() - timestamp >= 86_400_000) return null;
  const offsetChange = new Date(timestamp + 86_400_000).getTimezoneOffset() - local.getTimezoneOffset();
  if (offsetChange <= 0) return null;
  const repeated = new Date(timestamp + offsetChange * 60_000);
  return repeated.getTime() > now.getTime() && repeated.getDate() === local.getDate() && repeated.getHours() === local.getHours() && repeated.getMinutes() === local.getMinutes() ? repeated.getTime() : null;
}

function clockBoundaryBefore(now: Date, boundary: number): number {
  let left = now.getTime();
  const offset = now.getTimezoneOffset();
  while (left < boundary) {
    let right = Math.min(left + 86_400_000, boundary);
    if (new Date(right).getTimezoneOffset() !== offset) {
      while (right - left > 1) {
        const middle = Math.floor((left + right) / 2);
        if (new Date(middle).getTimezoneOffset() === offset) left = middle;
        else right = middle;
      }
      return right;
    }
    left = right;
  }
  return boundary;
}

export function nextRestrictedStart(schedule: RestrictedSchedule | null | undefined, now = new Date()): RestrictedStart | null {
  if (schedule == null || isInRestrictedHours(schedule, now)) return null;
  const minute = now.getHours() * 60 + now.getMinutes();
  let next: RestrictedStart | null = null;
  for (const rule of schedule.rules) {
    if (!rule.enabled || rule.start_time == null) continue;
    const start = minutes(rule.start_time);
    for (const day of rule.days) {
      let offset = (day - nativeDay(now) + 7) % 7;
      if (offset === 0 && start <= minute) offset = 7;
      const minutesUntil = offset * 1440 - minute + start;
      if (next == null || minutesUntil < next.minutesUntil) {
        const startAt = futureLocalTime(now, offset, start);
        if (startAt != null) next = { rule, minutesUntil, startAt };
      }
    }
  }
  return next;
}

export function restrictedRuleEndTime(rule: RestrictedScheduleRule, now: Date): number | null {
  if (rule.start_time == null || rule.end_time == null) return null;
  const minute = now.getHours() * 60 + now.getMinutes();
  const start = minutes(rule.start_time), end = minutes(rule.end_time);
  return futureLocalTime(now, start > end && minute >= start ? 1 : 0, end);
}

export function restrictedEndTime(schedule: RestrictedSchedule | null | undefined, now = new Date()): number | null {
  const minute = now.getHours() * 60 + now.getMinutes();
  for (const rule of schedule?.rules ?? []) {
    if (activeAt(rule, nativeDay(now), minute)) return restrictedRuleEndTime(rule, now);
  }
  return null;
}

export function nextRestrictedBoundary(schedule: RestrictedSchedule | null | undefined, now = new Date()): number | null {
  let next: number | null = null;
  for (const rule of schedule?.rules ?? []) {
    if (!rule.enabled || rule.start_time == null || rule.end_time == null || minutes(rule.start_time) === minutes(rule.end_time)) continue;
    const start = minutes(rule.start_time), end = minutes(rule.end_time);
    for (const day of rule.days) {
      const offset = (day - nativeDay(now) + 7) % 7;
      for (const week of [-7, 0, 7]) {
        const from = futureLocalTime(now, offset + week, start);
        const until = futureLocalTime(now, offset + week + (start > end ? 1 : 0), end);
        if (from != null && (next == null || from < next)) next = from;
        if (until != null && (next == null || until < next)) next = until;
      }
    }
  }
  return next == null ? null : clockBoundaryBefore(now, next);
}
