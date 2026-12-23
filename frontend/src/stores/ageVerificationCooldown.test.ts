import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";
import { DiscordAPIError } from "./actions/messages";
import { isAgeVerificationCoolingDown, recordAgeVerificationCooldown, useAgeVerificationCooldown } from "./ageVerificationCooldown";
import { emit } from "./dispatcher";

vi.mock("@/platform/native", () => ({ DiscordService: {} }));

const experiment = murmurhash3("2026-12-age-verification-rate-limit-ux");
function ready(bucket = 1, flags = 0, id = "viewer", owner = id) {
  emit("READY", {
    user: { id, username: id }, guilds: [],
    apex_experiments: { assignments: { 1: { [owner]: { assignments: [[experiment, bucket, flags]] } } } },
  });
}

function limited(seconds: number) {
  return new DiscordAPIError(429, { retry_after: seconds });
}

function Picker() {
  return useAgeVerificationCooldown() ? "blocked" : "available";
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  ready();
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("reopened pickers share the later deadline and accept shorter 429s without shortening it", () => {
  expect(renderToStaticMarkup(createElement(Picker))).toBe("available");
  expect(recordAgeVerificationCooldown(limited(2))).toBe(true);
  vi.advanceTimersByTime(1_000);
  expect(recordAgeVerificationCooldown(limited(1.25))).toBe(true);
  expect(recordAgeVerificationCooldown(limited(0.1))).toBe(true);
  vi.advanceTimersByTime(1_249);
  expect(isAgeVerificationCoolingDown()).toBe(true);
  expect(renderToStaticMarkup(createElement(Picker))).toBe("blocked");
  vi.advanceTimersByTime(1);
  expect(renderToStaticMarkup(createElement(Picker))).toBe("available");
  vi.setSystemTime(Date.now() - 1_000);
  expect(isAgeVerificationCoolingDown()).toBe(false);
});

test("a delay beyond one browser timeout expires at its own deadline", () => {
  recordAgeVerificationCooldown(limited(2_147_484));
  vi.advanceTimersByTime(2_147_483_999);
  expect(isAgeVerificationCoolingDown()).toBe(true);
  vi.advanceTimersByTime(1);
  expect(isAgeVerificationCoolingDown()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  ["focus", () => window.dispatchEvent(new Event("focus"))],
  ["visibility", () => document.dispatchEvent(new Event("visibilitychange"))],
  ["page restoration", () => window.dispatchEvent(new Event("pageshow"))],
  ["page resume", () => document.dispatchEvent(new Event("resume"))],
  ["desktop wake", () => emit("DESKTOP_IDLE", { idle: false, revision: 1 })],
  ["gateway resume", () => emit("RESUMED", null)],
] as const)("%s clears a frozen timer without waiting for the delayed callback", (_, wake) => {
  recordAgeVerificationCooldown(limited(5));
  vi.setSystemTime(Date.now() + 6_000);
  expect(isAgeVerificationCoolingDown()).toBe(false);
  wake();
  vi.setSystemTime(Date.now() - 6_000);
  expect(isAgeVerificationCoolingDown()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test("waking before expiry reschedules only the remaining time", () => {
  recordAgeVerificationCooldown(limited(5));
  vi.setSystemTime(Date.now() + 4_000);
  window.dispatchEvent(new Event("focus"));
  expect(isAgeVerificationCoolingDown()).toBe(true);
  vi.advanceTimersByTime(1_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(isAgeVerificationCoolingDown()).toBe(false);
});

test("only a Discord 429 with a finite positive numeric delay is handled", () => {
  for (const error of [null, { status: 429, body: { retry_after: 1 } }, new DiscordAPIError(429, {}),
    new DiscordAPIError(403, { retry_after: 1 }), limited(0), limited(-1), limited(NaN), limited(Infinity),
    limited("12" as unknown as number)]) {
    expect(recordAgeVerificationCooldown(error)).toBe(false);
    expect(isAgeVerificationCoolingDown()).toBe(false);
  }
});

test("control, other buckets, eligibility-only and another account's assignments do not enable cooldowns", () => {
  for (const bucket of [0, 2]) {
    ready(bucket);
    expect(recordAgeVerificationCooldown(limited(1))).toBe(false);
  }
  ready(1, 8);
  expect(recordAgeVerificationCooldown(limited(1))).toBe(false);
  ready(1, 0, "viewer", "another");
  expect(recordAgeVerificationCooldown(limited(1))).toBe(false);
  ready(1, 1);
  expect(recordAgeVerificationCooldown(limited(1))).toBe(true);
});

test("same-account READY, account replacement and logout retire a live cooldown", () => {
  for (const id of ["viewer", "replacement"]) {
    expect(recordAgeVerificationCooldown(limited(10))).toBe(true);
    ready(1, 0, id);
    expect(isAgeVerificationCoolingDown()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  }
  expect(recordAgeVerificationCooldown(limited(10))).toBe(true);
  emit("LOGOUT", null);
  expect(isAgeVerificationCoolingDown()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(recordAgeVerificationCooldown(limited(10))).toBe(false);
});
