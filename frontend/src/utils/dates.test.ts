import { afterEach, describe, expect, it } from "vitest";
import { getLocale, setLocale, t, tx } from "@/i18n";
import { setHourCycle } from "@/i18n/clock";
import {
  calendarFormat, shortCalendarTimestamp, compactTimestamp, dayDivider, formatElapsed, fullTimestamp, messageTimestamp,
  relativeText, relativeTime, TIMESTAMP_STYLES,
} from "./dates";

afterEach(async () => {
  await setLocale("en-US");
  setHourCycle("AUTO");
});

describe("language packs", () => {
  it("loads translated text, plurals and rich messages for a regional preference", async () => {
    await setLocale("de-AT");
    expect(getLocale()).toBe("de");
    expect(t("TdEu5X")).toBe("Freunde");
    expect(t("bVbB63")).toBe("Account auswählen");
    expect(t("9g2mqT")).toBe("Account hinzufügen");
    expect(t("hPBScv")).toBe("Dismiss popup window");
    expect(getLocale()).toBe("de");
    expect(t("Rea2gR", { hours: 1 })).toMatch(/^1\sStunde$/);
    expect(t("Rea2gR", { hours: 2 })).toMatch(/^2\sStunden$/);
    expect(tx("Qvg+6+", { username: "Kai" })).toContainEqual(expect.objectContaining({
      type: "strong", props: expect.objectContaining({ children: "Kai" }),
    }));
  });

  it("resolves regional variants and falls back to English for an unsupported language", async () => {
    for (const [region, expected] of [
      ["es", "es-ES"], ["es-MX", "es-419"], ["zh-Hant-HK", "zh-TW"], ["zh-Hans", "zh-CN"],
      ["pt-PT", "pt-BR"], ["sv", "sv-SE"], ["nb", "no"], ["en-GB", "en-GB"], ["sk", "en-US"],
    ]) {
      await setLocale(region);
      expect(getLocale()).toBe(expected);
    }
    expect(t("TdEu5X")).toBe("Friends");
  });

  it("does not apply a late translation after reverting to the active language", async () => {
    await setLocale("fr");
    await Promise.all([setLocale("ja"), setLocale("fr")]);
    expect(t("TdEu5X")).toBe("Amis");
    await Promise.all([setLocale("de"), setLocale("en-US")]);
    expect(t("TdEu5X")).toBe("Friends");
  });
});

describe("localized message dates", () => {
  const date = new Date(2026, 11, 3, 15, 4, 9);
  const later = new Date(2026, 11, 5, 12).getTime();

  it("uses the recording's local day and switches to an absolute date at one week", async () => {
    const recorded = date.toISOString();
    expect(shortCalendarTimestamp(recorded, +date)).toBe("3:04 PM");
    expect(shortCalendarTimestamp(recorded, +new Date(2026, 11, 4, 0, 1))).toBe("Yesterday at 3:04 PM");
    expect(shortCalendarTimestamp(recorded, +new Date(2026, 11, 9))).toBe("Thursday");
    expect(shortCalendarTimestamp(recorded, +new Date(2026, 11, 10))).toBe("12/03/2026");
    expect(shortCalendarTimestamp("not a date")).toBeUndefined();
    await setLocale("de");
    expect(shortCalendarTimestamp(recorded, later)).toBe("Donnerstag");
    expect(t("CJ0I6C", { count: 2 })).toBe("2 weitere Teilnehmer");
  });

  it("changes the date order, weekday and clock when switching locales", async () => {
    await setLocale("de");
    expect(dayDivider(date)).toBe("3. Dezember 2026");
    expect(messageTimestamp(date.toISOString(), later)).toBe("03.12.2026 15:04");
    expect(fullTimestamp(date)).toMatch(/Donnerstag.*3\. Dezember 2026.*15:04/);
    expect(TIMESTAMP_STYLES.S(date)).toBe("03.12.2026 15:04:09");

    await setLocale("en-US");
    expect(dayDivider(date)).toBe("December 3, 2026");
    expect(messageTimestamp(date, later)).toBe("12/03/2026 3:04 PM");
    expect(fullTimestamp(date)).toBe("Thursday, December 3, 2026 3:04 PM");
  });

  it("overrides the local clock for compact times, markdown and tooltips, then restores it", async () => {
    await setLocale("de");
    expect(compactTimestamp(date)).toBe("15:04");
    setHourCycle("H12");
    expect(compactTimestamp(date)).toMatch(/^0?3:04\sPM$/);
    expect(TIMESTAMP_STYLES.T(date)).toMatch(/^0?3:04:09\sPM$/);
    expect(fullTimestamp(date)).toMatch(/3:04\sPM$/);
    setHourCycle("AUTO");
    expect(compactTimestamp(date)).toBe("15:04");
    await setLocale("en-US");
    setHourCycle("H23");
    expect(compactTimestamp(new Date(2026, 11, 3, 0, 4))).toBe("00:04");
    expect(fullTimestamp(date)).toBe("Thursday, December 3, 2026 15:04");
  });

  it("changes calendar labels at local midnight even across a year boundary", async () => {
    await setLocale("de");
    const before = new Date(2026, 11, 31, 23, 59);
    const after = new Date(2027, 0, 1, 0, 1);
    expect(messageTimestamp(before, +after)).toMatch(/^gestern.*23:59$/);
    expect(messageTimestamp(after, +before)).toMatch(/^morgen.*00:01$/);
    expect(messageTimestamp(after, +after)).toBe("00:01");
    expect(calendarFormat(after, +after)).toMatch(/^heute.*00:01$/);
    expect(messageTimestamp(new Date(2027, 0, 2), +before)).toBe("02.01.2027");
  });
});

describe("localized durations", () => {
  it("keeps numeric chat thresholds separate from elapsed labels and unsigned call durations", async () => {
    await setLocale("de");
    expect(relativeText(-120)).toBe("2 Minuten");
    expect(relativeTime(-120_000, 0)).toBe("vor 2 Minuten");
    expect(relativeTime(60_000, 0)).toBe("in 1 Minute");
    expect(relativeTime(21 * 3_600_000, 0)).toBe("in 21 Stunden");
    expect(relativeTime(22 * 3_600_000, 0)).toBe("in 1 Tag");
    expect(formatElapsed(24 * 3_600_000, 0)).toBe("morgen");
    expect(relativeText(26 * 86_400)).toBe("1 Monat");
  });

  it("retains US phrasing at the second, hour and year thresholds", () => {
    expect(relativeTime(-59_000, 0)).toBe("a few seconds ago");
    expect(relativeTime(60_000, 0)).toBe("in a minute");
    expect(relativeTime(3_600_000, 0)).toBe("in an hour");
    expect(relativeText(330 * 86_400)).toBe("a year");
  });
});
