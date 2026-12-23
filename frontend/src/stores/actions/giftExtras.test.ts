import { expect, test } from "vitest";
import { fetchGiftingBadge, giftRetailers } from "./giftExtras";
import type { PrivatePanelSession } from "./privatePanelSession";

function session(body: unknown): PrivatePanelSession {
  return { account: "1", assertCurrent() {}, async request<T>() { return body as T; } };
}

const tiers = [
  { key: "first", name: "First", requirements: [{ threshold: 1 }] },
  { key: "last", name: "Last", requirements: [{ threshold: 10 }] },
];

test("retailers require an explicit treatment and a supported store country", () => {
  for (const bucket of [-1, 0, 2]) expect(giftRetailers(bucket, "US")).toBeUndefined();
  for (const country of [undefined, "", "DE", "us"]) expect(giftRetailers(1, country)).toBeUndefined();
  expect(giftRetailers(1, "FR")?.map(([name]) => name)).toEqual(["Micromania"]);
  expect(giftRetailers(1, "US")?.map(([name]) => name)).toEqual(["Walmart", "Best Buy®", "Target", "GameStop"]);
});

test("a different badge, empty tiers or a stale session cannot reveal progress", async () => {
  expect(await fetchGiftingBadge(session({ badge_id: 1, tiers }))).toBeUndefined();
  expect(await fetchGiftingBadge(session({ badge_id: 17, tiers: [] }))).toBeUndefined();
  const stale = session({ badge_id: 17, tiers });
  stale.assertCurrent = () => { throw new DOMException("Closed", "AbortError"); };
  await expect(fetchGiftingBadge(stale)).rejects.toMatchObject({ name: "AbortError" });
});

test("remaining gifts use the first requirement, not the meter's tier threshold", async () => {
  const progress = [{ current: 4, threshold: 7 }, { current: 20, threshold: 30 }];
  const badge = await fetchGiftingBadge(session({ badge_id: 17, tiers, current_tier: "first", next_tier: "last", progress }));
  expect(badge).toMatchObject({ current: { name: "First" }, next: { name: "Last" }, remaining: 3, threshold: 10, percent: 40 });
});

test("zero and completed progress retain the tiers and completion is capped", async () => {
  const pending = await fetchGiftingBadge(session({ badge_id: 17, tiers, next_tier: "first" }));
  expect(pending).toMatchObject({ count: 0, next: { name: "First" }, percent: 0 });
  const done = await fetchGiftingBadge(session({ badge_id: 17, tiers, current_tier: "last", progress: [{ current: 14 }] }));
  expect(done).toMatchObject({ threshold: 10, remaining: 0, percent: 100 });
});

test("badge metadata cannot introduce tracking URLs or third-party image hosts", async () => {
  const icon = `https://cdn.discordapp.com/badge-icons/${"a".repeat(32)}.png`;
  const badge = await fetchGiftingBadge(session({ badge_id: 17, tiers: [
    { ...tiers[0], complex_icon_static_url: "https://example.org/image.png", simple_icon_url: icon },
    { ...tiers[1], complex_icon_static_url: `${icon}?tracking=1`, simple_icon_url: "https://cdn.discordapp.com/attachments/1/2/icon.png" },
  ] }));
  expect(badge?.tiers.map((tier) => tier.icon)).toEqual([icon, undefined]);
});
