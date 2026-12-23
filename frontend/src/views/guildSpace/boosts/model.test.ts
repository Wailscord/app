import { expect, test } from "vitest";
import type { Guild } from "@/discord/types";
import type { GuildSpacePowerup, GuildSpacePowerupEntitlement } from "@/stores/guildSpace";
import { availableBoostSlots, availableForPowerup, boostActivation, boostBalance, boostBlocker, boostSKUs, type BoostSlot } from "./model";

const guild: Guild = { id: "1", name: "Server", icon: null, owner_id: "2", features: [], roles: [], emojis: [], premium_tier: 2, premium_subscription_count: 20 };
const level: GuildSpacePowerup = { type: "level", skuId: boostSKUs.levels[2], title: "Level 3", cost: 7, dependencies: [boostSKUs.levels[1]] };
const vanity: GuildSpacePowerup = { type: "perk", skuId: boostSKUs.vanity, title: "Custom Invite Link", cost: 5, dependencies: [] };
const entitlement = (skuId: string, dependency?: string): GuildSpacePowerupEntitlement => ({ id: `entitlement-${skuId}`, sku_id: skuId, sku: { dependent_sku_id: dependency } });

test("availability subtracts native tier, standalone features and game-server spend without double-charging a level-included perk", () => {
  const game: GuildSpacePowerupEntitlement = { id: "game", sku_id: "game-sku", tenant_metadata: { guild_monetization: { game_server: { boost_price: 4 } } },
    sku: { tenant_metadata: { guild_monetization: { game_server: { boost_price: 9 } } } } };
  expect(boostBalance({ ...guild, premium_features: { features: ["GUILD_TAGS", "VANITY_URL"] } }, [game])).toEqual({ total: 20, spent: 19, available: 1 });
  expect(boostBalance({ ...guild, premium_tier: 3, premium_features: { features: ["GUILD_TAGS", "VANITY_URL"] } }, [game])).toEqual({ total: 20, spent: 21, available: 0 });
});

test("theme feature grants enable native controls without fabricating a paid entitlement", () => {
  expect(boostActivation({ ...guild, features: ["GUILD_THEME"] }, boostSKUs.theme, [])).toBe("powerup");
  expect(boostActivation(guild, boostSKUs.theme, [])).toBe("inactive");
});

test("applied boosts use the native feature-store costs, not arbitrary catalog entitlement prices", () => {
  const theme = { ...entitlement(boostSKUs.theme), sku: { powerup_metadata: { boost_price: 3 } } };
  const upload = { ...entitlement(boostSKUs.uploads), sku: { powerup_metadata: { boost_price: 5 } } };
  expect(boostBalance({ ...guild, premium_features: { features: ["GUILD_THEME"] } }, [theme, upload]))
    .toEqual({ total: 20, spent: 7, available: 13 });
});

test("level activation credits the actual active vanity cost but never credits an inactive or unrelated perk", () => {
  const catalog = new Map([[level.skuId, level], [vanity.skuId, vanity]]);
  expect(availableForPowerup({ ...guild, premium_subscription_count: 7 }, level, [entitlement(vanity.skuId)], catalog)).toBe(5);
  expect(availableForPowerup({ ...guild, premium_subscription_count: 7 }, level, [], catalog)).toBe(0);
  expect(availableForPowerup({ ...guild, premium_subscription_count: 7 }, vanity, [entitlement(vanity.skuId)], catalog)).toBe(0);
});

test("level and override activation cannot be disabled as a purchased standalone entitlement", () => {
  expect(boostActivation({ ...guild, premium_tier: 3 }, vanity.skuId, [entitlement(vanity.skuId)])).toBe("level");
  expect(boostBlocker({ ...guild, premium_tier: 3 }, vanity, [entitlement(vanity.skuId)])).toEqual({ kind: "included" });
  const override = { ...guild, features: ["PREMIUM_TIER_3_OVERRIDE"], premium_features: { features: ["GUILD_TAGS", "VANITY_URL"] } };
  expect(boostActivation(override, boostSKUs.tag, [])).toBe("override");
  expect(boostActivation(override, vanity.skuId, [])).toBe("inactive");
  expect(boostActivation(override, boostSKUs.theme, [])).toBe("inactive");
  expect(boostBalance(override, [])).toEqual({ total: 20, spent: 5, available: 15 });
});

test("activation requires dependencies and deactivation requires removing purchased dependents first", () => {
  const prior = entitlement(boostSKUs.levels[1]);
  expect(boostBlocker(guild, level, [])).toEqual({ kind: "dependency", skuId: boostSKUs.levels[1] });
  expect(boostBlocker(guild, level, [prior])).toBeNull();
  const badge: GuildSpacePowerup = { type: "perk", skuId: boostSKUs.badgePacks[0], title: "Pet Badges", cost: 3, dependencies: [boostSKUs.tag] };
  const tag: GuildSpacePowerup = { type: "perk", skuId: boostSKUs.tag, title: "Server Tag", cost: 3, dependencies: [] };
  expect(boostBlocker(guild, tag, [entitlement(tag.skuId), entitlement(badge.skuId, tag.skuId)])).toEqual({ kind: "dependent", skuId: badge.skuId });
  expect(boostBlocker(guild, tag, [entitlement(tag.skuId)])).toBeNull();
});

test("slot cooldown includes its exact endpoint and canceled but unassigned slots remain usable", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const slot = (id: string, extra: Partial<BoostSlot> = {}): BoostSlot => ({ id, subscription_id: "paid", canceled: false, premium_guild_subscription: null, ...extra });
  const ready = slot("ready", { canceled: true });
  expect(availableBoostSlots([ready, slot("cooldown", { cooldown_ends_at: new Date(now).toISOString() }),
    slot("used", { premium_guild_subscription: { id: "applied", guild_id: "other" } }),
    slot("elapsed", { cooldown_ends_at: new Date(now - 1).toISOString() })], now).map((slot) => slot.id)).toEqual(["ready", "elapsed"]);
});
