import { expect, test } from "vitest";
import { birthdayOptions, birthdayValue } from "./birthday";

test("birthday menus use the local date order, translated months and the current year through 100 years ago", () => {
  expect(birthdayOptions("en-US", 2026).order).toEqual(["month", "day", "year"]);
  expect(birthdayOptions("ja", 2026).order).toEqual(["year", "month", "day"]);
  const de = birthdayOptions("de", 2026);
  expect(de.order).toEqual(["day", "month", "year"]);
  expect(de.month[2]).toEqual({ value: "3", label: "März" });
  expect(de.year.map(({ value }) => Number(value))).toEqual(Array.from({ length: 101 }, (_, i) => 2026 - i));
});

test("the extra confirmation ends on the eighteenth birthday in local time", () => {
  const date = { day: "9", month: "2", year: "2008" };
  expect(birthdayValue(date, new Date(2026, 1, 8, 23, 59))).toEqual({ age: 17, date: "2008-02-09" });
  expect(birthdayValue(date, new Date(2026, 1, 9))).toEqual({ age: 18, date: "2008-02-09" });
  const leap = { ...date, day: "29" };
  expect(birthdayValue(leap, new Date(2026, 1, 28))?.age).toBe(18);
  expect(birthdayValue(leap, new Date(2024, 1, 28))?.age).toBe(15);
});

test("partial dates are quiet; impossible days and future dates cannot be submitted", () => {
  const today = new Date(2026, 0, 1);
  expect(birthdayValue({ day: "31", month: "4" }, today)).toBeUndefined();
  expect(birthdayValue({ day: "31", month: "4", year: "2004" }, today)).toBeNull();
  expect(birthdayValue({ day: "29", month: "2", year: "2003" }, today)).toBeNull();
  expect(birthdayValue({ day: "2", month: "1", year: "2026" }, today)).toBeNull();
  expect(birthdayValue({ day: "1", month: "1", year: "2026" }, today)).toEqual({ date: "2026-01-01", age: 0 });
});
