import { expect, test } from "vitest";
import type { DiscountOffer, TrialOffer } from "@/platform/native";
import { shopCountdown } from "@/views/guilds/shopTab";
import { offerNoticeStart } from "./offerNotices";

const DAY = 86_400_000, end = Date.parse("2026-10-20T00:00:00Z"), expires_at = new Date(end).toISOString();
const trial = (trial_id: string, expires: string | null = expires_at) => ({ trial_id, expires_at: expires }) as TrialOffer;

test("an offer is announced a week before it ends, and a short trial four days before", () => {
  expect(offerNoticeStart({ trial: trial("1") })).toBe(end - 7 * DAY);
  expect(offerNoticeStart({ trial: trial("1268347360493174784") })).toBe(end - 4 * DAY);
  expect(offerNoticeStart({ trial: trial("1161363847311785984") })).toBeUndefined();
  expect(offerNoticeStart({ trial: trial("1", null) })).toBeUndefined();
  expect(offerNoticeStart({ trial: trial("1161363847311785984"), discount: { expires_at } as DiscountOffer })).toBe(end - 7 * DAY);
});

test("the Shop badge counts down in whole units and stops at the end", () => {
  expect(shopCountdown(end, end - 2 * DAY - 1)).toContain("2");
  expect(shopCountdown(end, end - DAY + 1)).toContain("23");
  expect(shopCountdown(end, end - 1000)).toBeTruthy();
  expect(shopCountdown(end, end)).toBeUndefined();
});
