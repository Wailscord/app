import { getLocale, t } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import type { FamilyScheduleRule, FamilyTime } from "./types";

export const scheduleDays = [7, 1, 2, 3, 4, 5, 6];
export const minutes = (time: FamilyTime) => time.hours * 60 + time.minutes;
export const scheduleTime = (value: number) => ({ hours: Math.floor(value / 60), minutes: value % 60, seconds: 0, nanos: 0 });

export function scheduleLabels(locale = getLocale()) {
  const day = dateFormatter(locale, "schedule-day", { weekday: "short" });
  const clock = dateFormatter(locale, "schedule-clock", { hour: "numeric", minute: "2-digit" });
  const days = scheduleDays.map((_, i) => day.format(new Date(2025, 0, i + 5)));
  const time = (value: number) => clock.format(new Date(2025, 0, 1, 0, value));
  function range(rule: FamilyScheduleRule) {
    return rule.start_time && rule.end_time ? `${time(minutes(rule.start_time))} \u2013 ${time(minutes(rule.end_time))}` : "";
  }
  function repeat(selected: number[]) {
    const mask = selected.reduce((bits, n) => bits | (1 << (n - 1)), 0);
    if (mask === 0b1111111) return t("bPjqd1");
    if (mask === 0b0011111) return t("4dr9L9");
    if (mask === 0b1100000) return t("6lTTJ+");
    return days.filter((_, i) => selected.includes(scheduleDays[i])).join(", ");
  }
  return { days, time, range, repeat };
}

export function scheduleChoices(selected: number, query: string, time: (value: number) => string, start?: number) {
  const values = new Set<number>();
  const base = start == null ? 0 : Math.floor(start / 30) + 1;
  for (let i = 0; i < (start == null ? 48 : 47); i++) values.add(((base + i) % 48) * 30);
  values.add(selected);
  const locale = getLocale(), prefix = query.trim().toLocaleLowerCase(locale);
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(prefix);
  if (match) {
    const hour = Number(match[1]), minute = Number(match[2].padEnd(2, "0"));
    if (hour < 24 && minute < 60) {
      values.add(hour * 60 + minute);
      if (hour >= 1 && hour <= 12) values.add((hour === 12 ? 0 : hour + 12) * 60 + minute);
    }
  }
  const distance = (value: number) => start == null ? value : value > start ? value - start : 1440 - start + value;
  return Array.from(values).sort((a, b) => distance(a) - distance(b)).flatMap((value) => {
    const label = time(value);
    if (prefix) {
      const key = `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
      if (!key.startsWith(prefix) && !label.toLocaleLowerCase(locale).startsWith(prefix)) return [];
    }
    const delta = distance(value);
    return [{ value: String(value), label, duration: start == null ? null : t(delta % 60 ? "wcrXLM" : "hFDcmZ", { hours: Math.floor(delta / 60) }) }];
  });
}

export function scheduleConflicts(selected: number[], rules: FamilyScheduleRule[], editing?: string) {
  return scheduleDays.flatMap((day, index) => {
    if (!selected.includes(day)) return [];
    const rule = rules.find((r) => r.rule_id !== editing && r.days.includes(day));
    return rule ? [{ index, rule }] : [];
  });
}
