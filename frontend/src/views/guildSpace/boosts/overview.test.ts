import { expect, test } from "vitest";
import type { GuildSpacePowerup } from "@/stores/guildSpace";
import { idFromTimestamp } from "@/utils/snowflake";
import { boostActivity, type AppliedBoost } from "./activity";
import { badgeGroup, badgeSummary, boostCatalog, featuredPerks, selectedListing } from "./catalog";
import type { Guild } from "@/discord/types";
import { boostSKUs } from "./model";

test("theme comes first and the ordered pack group follows Server Tags, including SKU links", () => {
  const [pets, flex, plants, bugs] = boostSKUs.badgePacks;
  const items = new Map<string, GuildSpacePowerup>();
  for (const id of [pets, boostSKUs.uploads, flex, boostSKUs.tag, boostSKUs.theme, bugs, plants]) {
    items.set(id, { type: "perk", skuId: id, title: id, cost: 3, dependencies: [] });
  }
  const { perks, packs } = boostCatalog(items);
  expect(perks.map((item) => item === badgeGroup ? item : item.skuId)).toEqual([boostSKUs.theme, boostSKUs.uploads, boostSKUs.tag, badgeGroup]);
  expect(packs.map((pack) => pack.skuId)).toEqual([bugs, pets, plants, flex]);
  expect(selectedListing(items, packs, flex)).toBe(badgeGroup);
  expect(selectedListing(items, packs, badgeGroup)).toBe(badgeGroup);
  expect(selectedListing(items, packs, boostSKUs.theme)).toBe(boostSKUs.theme);
  expect(selectedListing(items, packs, "43")).toBeUndefined();
  expect(selectedListing(new Map(), [], badgeGroup)).toBeUndefined();
  expect(featuredPerks(items).map((item) => item.skuId)).toEqual([boostSKUs.tag, boostSKUs.uploads]);
  const guild: Guild = { id: "10", name: "Server", icon: null, owner_id: "2", features: [], roles: [], emojis: [] };
  packs[0].cost = 2;
  expect(badgeSummary(guild, packs, [])).toEqual({ cost: 2, active: false, more: true });
  const ends = "2027-02-14T20:00:00Z";
  expect(badgeSummary(guild, packs, [{ id: "31", sku_id: pets, ends_at: "2027-02-16T00:00:00Z" }, { id: "32", sku_id: bugs, ends_at: ends }]))
    .toEqual({ cost: 5, active: true, more: false, expiry: ends });
  expect(badgeSummary({ ...guild, features: ["PREMIUM_TIER_3_OVERRIDE"] }, packs, [])).toMatchObject({ active: true, cost: 0 });
});

test("the 72-hour warning starts at the boundary, expires on time and sorts by actual event date", () => {
  const now = Date.UTC(2026, 8, 24);
  const day = 86_400_000;
  const row = (daysAgo: number, end?: number): AppliedBoost => ({ id: idFromTimestamp(now - day * daysAgo), guild_id: "10", user_id: "20", ended: false,
    ends_at: end === undefined ? null : new Date(end).toISOString() });
  const rows = [row(3, now + 3 * day + 1), row(4, now + 3 * day), row(2, now), { ...row(1), ended: true },
    { ...row(5, now + day), user: { id: "22", username: "Ada" } }, { ...row(6), guild_id: "11" }, { ...row(7), id: "not a snowflake" }];
  const events = boostActivity("10", rows, now);
  expect(events.map(({ phase, timestamp }) => [phase, timestamp])).toEqual([
    ["expiring", now], ["expired", now], ["expired", now - day], ["expiring", now - 2 * day], ["gave", now - 3 * day],
  ]);
  expect(events[3]).toMatchObject({ userId: "22", username: "Ada", end: now + day });
});
