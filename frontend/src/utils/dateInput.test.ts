import { afterEach, expect, test, vi } from "vitest";
import * as i18n from "@/i18n";
import { parseDateInput, timestampChoices } from "./dateInput";

const now = new Date(2026, 11, 22, 15, 30);
const at = (...parts: [number, number, number, number?, number?]) => new Date(...parts).getTime();

test.each([
  ["5pm", at(2026, 11, 22, 17)],
  ["17:45", at(2026, 11, 22, 17, 45)],
  ["530pm", at(2026, 11, 22, 17, 30)],
  ["tomorrow at 9am", at(2026, 11, 23, 9)],
  ["dec 25 8:15 pm", at(2026, 11, 25, 20, 15)],
  ["9am on Jan 5", at(2027, 0, 5, 9)],
  ["2027-02-01 12:00", at(2027, 1, 1, 12)],
  ["in 2 hours", at(2026, 11, 22, 17, 30)],
  ["3 days ago", at(2026, 11, 19, 15, 30)],
  ["next monday 10am", at(2026, 11, 28, 10)],
])("%s", (text, expected) => {
  expect(parseDateInput(text, now)?.date.getTime()).toBe(expected);
});

test.each(["", "lunch", "25pm", "feb 30", "5pm with friends", "in the morning"])("%j is not a date", (text) => {
  expect(parseDateInput(text, now)).toBeNull();
});

test("a time that already passed offers tomorrow before today", () => {
  const choices = timestampChoices("9am", now);
  expect(choices.map((c) => c.description).filter(Boolean)).toEqual(["Time only", "Tomorrow", "Today"]);
  expect(choices[1].timestamp).toBe(String(at(2026, 11, 23, 9) / 1000));
  expect(timestampChoices("9pm", now).map((c) => c.description).filter(Boolean)).toEqual(["Time only", "Today"]);
});

afterEach(() => vi.restoreAllMocks());

test.each([
  ["de", "in 3 Stunden", at(2026, 11, 22, 18, 30)],
  ["de", "vor 2 Tagen", at(2026, 11, 20, 15, 30)],
  ["de", "übermorgen um 9:15", at(2026, 11, 24, 9, 15)],
  ["fr", "il y a 1 heure", at(2026, 11, 22, 14, 30)],
  ["fr", "25 décembre à 20:00", at(2026, 11, 25, 20)],
  ["cs", "24. prosince 18:00", at(2026, 11, 24, 18)],
  ["ja", "3日後", at(2026, 11, 25, 15, 30)],
  ["de", "in 2 hours", at(2026, 11, 22, 17, 30)],
])("%s: %s", (locale, text, expected) => {
  vi.spyOn(i18n, "getLocale").mockReturnValue(locale);
  expect(parseDateInput(text, now)?.date.getTime()).toBe(expected);
});
