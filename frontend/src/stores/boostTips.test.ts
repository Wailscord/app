import { expect, test } from "vitest";
import type { Guild } from "@/discord/types";
import { boostSKUs } from "@/views/guildSpace/boosts/model";
import { almostReached, boostNews, newPerkVersion, type BoostPerks } from "./boostTips";
import type { GuildSpacePowerup } from "./guildSpace";

const [levelOne, levelTwo] = boostSKUs.levels, [pets, , plants] = boostSKUs.badgePacks;
const perk = (skuId: string, cost: number, dependencies: string[] = []): [string, GuildSpacePowerup] => [skuId, { type: "perk", skuId, title: skuId, cost, dependencies }];
function server(count: number, owned: string[] = [], tier = 0, features: string[] = []): BoostPerks {
  return { guild: { id: "1", name: "Lounge", features: [], premium_tier: tier, premium_subscription_count: count, premium_features: { features } } as unknown as Guild,
    powerups: new Map([perk(levelOne, 2), perk(levelTwo, 5, [levelOne]), perk(boostSKUs.tag, 3), perk(boostSKUs.uploads, 4), perk(pets, 3, [boostSKUs.tag]), perk(plants, 3, [boostSKUs.tag])]),
    entitlements: owned.map((sku_id, i) => ({ id: String(i), sku_id, user_id: "9" })) };
}
const never = () => false;

test("suggests a perk only when a boost or two are missing and its requirements are met", () => {
  expect(almostReached(server(1)).map(({ powerup, missing }) => [powerup.skuId, missing])).toEqual([[levelOne, 1]]);
  expect(almostReached(server(2)).map(({ powerup }) => powerup.skuId)).toEqual([boostSKUs.tag]);
});
test("announces the highest level reached until it was dismissed", () => {
  const reached = server(7, [levelOne, levelTwo], 2);
  expect(boostNews(reached, never)).toMatchObject({ kind: "reached", powerup: { skuId: levelTwo }, content: 6 });
  expect(boostNews(reached, (id) => id === 6)).toBeUndefined();
});
test("names the perks that unspent boosts pay for", () => {
  expect(boostNews(server(3), never)).toMatchObject({ kind: "purchasable", content: 8, powerups: [{ skuId: boostSKUs.tag }] });
  expect(boostNews(server(4), never)).toMatchObject({ content: 9, powerups: [{ skuId: boostSKUs.tag }, { skuId: boostSKUs.uploads }] });
  expect(boostNews(server(2), never)).toBeUndefined();
});
test("the news follow the perks a server already uses", () => {
  expect(newPerkVersion(server(0))).toBe(5);
  expect(newPerkVersion(server(0, [boostSKUs.uploads]))).toBe(4);
  expect(newPerkVersion(server(0, [boostSKUs.uploads, plants]))).toBe(2);
  expect(newPerkVersion(server(0, [boostSKUs.uploads, plants, pets]))).toBe(0);
});
