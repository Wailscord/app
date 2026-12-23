import { describe, expect, test, vi } from "vitest";
import { isInRestrictedHours, nextRestrictedBoundary, nextRestrictedStart, normalizeRestrictedSchedule, restrictedEndTime, type RestrictedSchedule, type RestrictedScheduleRule } from "./restrictedSchedule";

const monday: RestrictedScheduleRule = { rule_id: "monday", label: "Evening", days: [1], enabled: true, start_time: { hours: 9, minutes: 0 }, end_time: { hours: 10, minutes: 0 } };
const schedule: RestrictedSchedule = { rules: [monday] };

describe("own weekly downtime in the device's local clock", () => {
  test.each([
    [new Date(2026, 0, 5, 8, 59, 59, 999), false],
    [new Date(2026, 0, 5, 9), true],
    [new Date(2026, 0, 5, 9, 59, 59, 999), true],
    [new Date(2026, 0, 5, 10), false],
    [new Date(2026, 0, 6, 9, 30), false],
  ])("start is inclusive and end is exclusive at %s", (date, active) => {
    expect(isInRestrictedHours(schedule, date)).toBe(active);
  });

  test("overnight hours belong to the starting day, including Sunday to Monday", () => {
    const overnight = { rules: [{ ...monday, days: [7], start_time: { hours: 22, minutes: 0 }, end_time: { hours: 6, minutes: 0 } }] };
    expect(isInRestrictedHours(overnight, new Date(2026, 0, 4, 21, 59))).toBe(false);
    expect(isInRestrictedHours(overnight, new Date(2026, 0, 4, 22))).toBe(true);
    expect(isInRestrictedHours(overnight, new Date(2026, 0, 5, 5, 59))).toBe(true);
    expect(isInRestrictedHours(overnight, new Date(2026, 0, 5, 6))).toBe(false);
    expect(isInRestrictedHours(overnight, new Date(2026, 0, 5, 22))).toBe(false);
    expect(restrictedEndTime(overnight, new Date(2026, 0, 4, 23))).toBe(new Date(2026, 0, 5, 6).getTime());
    expect(nextRestrictedBoundary(overnight, new Date(2026, 0, 5, 1))).toBe(new Date(2026, 0, 5, 6).getTime());
  });

  test("disabled, incomplete, empty-day and zero-length rules do not block", () => {
    for (const rule of [{ ...monday, enabled: false }, { ...monday, start_time: null }, { ...monday, end_time: null }, { ...monday, days: [] }, { ...monday, end_time: monday.start_time }]) {
      expect(isInRestrictedHours({ rules: [rule] }, new Date(2026, 0, 5, 9, 30))).toBe(false);
      expect(nextRestrictedBoundary({ rules: [rule] }, new Date(2026, 0, 5, 9, 30))).toBeNull();
    }
    expect(normalizeRestrictedSchedule(null)).toBeNull();
    expect(normalizeRestrictedSchedule({ rules: [null, { enabled: true }] })).toEqual({ rules: [] });
  });

  test("the next start rolls into next week and suppresses warnings while already restricted", () => {
    expect(nextRestrictedStart(schedule, new Date(2026, 0, 5, 9, 30))).toBeNull();
    expect(nextRestrictedStart(schedule, new Date(2026, 0, 11, 23))).toMatchObject({ minutesUntil: 600, startAt: new Date(2026, 0, 12, 9).getTime() });
    expect(nextRestrictedBoundary(schedule, new Date(2026, 0, 5, 9))).toBe(new Date(2026, 0, 5, 10).getTime());
    expect(nextRestrictedBoundary(schedule, new Date(2026, 0, 5, 10))).toBe(new Date(2026, 0, 12, 9).getTime());
  });

  test("daylight saving transitions wake the local-clock evaluator and repeated end times stay in the current occurrence", () => {
    vi.stubEnv("TZ", "America/New_York");
    try {
      const spring = { rules: [{ ...monday, days: [7], start_time: { hours: 2, minutes: 30 }, end_time: { hours: 3, minutes: 30 } }] };
      expect(nextRestrictedBoundary(spring, new Date("2026-03-08T06:45:00Z"))).toBe(Date.parse("2026-03-08T07:00:00Z"));
      expect(isInRestrictedHours(spring, new Date("2026-03-08T07:00:00Z"))).toBe(true);
      const fall = { rules: [{ ...monday, days: [7], start_time: { hours: 1, minutes: 30 }, end_time: { hours: 1, minutes: 45 } }] };
      expect(nextRestrictedBoundary(fall, new Date("2026-11-01T05:50:00Z"))).toBe(Date.parse("2026-11-01T06:00:00Z"));
      expect(nextRestrictedBoundary(fall, new Date("2026-11-01T06:00:00Z"))).toBe(Date.parse("2026-11-01T06:30:00Z"));
      expect(isInRestrictedHours(fall, new Date("2026-11-01T06:35:00Z"))).toBe(true);
      expect(restrictedEndTime(fall, new Date("2026-11-01T06:35:00Z"))).toBe(Date.parse("2026-11-01T06:45:00Z"));
    } finally { vi.unstubAllEnvs(); }
  });

  test("re-evaluating a changed local clock immediately changes the decision", () => {
    expect(isInRestrictedHours(schedule, new Date(2026, 0, 5, 8, 59))).toBe(false);
    expect(isInRestrictedHours(schedule, new Date(2026, 0, 5, 9, 45))).toBe(true);
    expect(isInRestrictedHours(schedule, new Date(2026, 0, 5, 8, 30))).toBe(false);
  });
});
