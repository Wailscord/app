import { expect, test } from "vitest";
import type { Guild } from "@/discord/types";
import type { BoostSlot } from "@/views/guildSpace/boosts/model";
import { arrangeServers } from "./activityServers";
import { contentAgeNotice, messageAgeNotice, profileVisibilityLocked, type AgeNoticePolicy } from "./agePolicy";
import { reconnectUpsell } from "./connectionPerks";
import { nitroPresets, shuffledPreset } from "./nitroPresets";
import { boostCounts, pauseLocked, type BoostPlanState } from "./serverBoostData";
import { roleMemberships } from "./roleMembershipData";

const nitro = { plan_id: "511651880837840896", quantity: 1 };

test("servers sort by joined date or by whether activity is shared, with ties in server order", () => {
  const guilds = [{ id: "1", joined_at: "2024-01-01T00:00:00Z" }, { id: "2", joined_at: "2025-01-01T00:00:00Z" }, { id: "3", joined_at: "2023-01-01T00:00:00Z" }] as Guild[];
  const ids = (by: Parameters<typeof arrangeServers>[2]) => arrangeServers(guilds, ["3", "1", "2"], by, new Set(["3"])).map(({ id }) => id);
  expect(ids("server")).toEqual(["3", "1", "2"]);
  expect(ids("joined")).toEqual(["2", "1", "3"]);
  expect(ids("on")).toEqual(["1", "2", "3"]);
  expect(ids("off")).toEqual(["3", "1", "2"]);
});

test("teen defaults lock profile visibility until an adult age is confirmed", () => {
  const policy: AgeNoticePolicy = { status: 1, nsfwAllowed: true, teenDefaults: 64, ageGates: 1, managed: false, rollout: true };
  expect(profileVisibilityLocked(policy)).toBe(true);
  expect(profileVisibilityLocked({ ...policy, status: 3 })).toBe(false);
  expect(messageAgeNotice(policy)).toBe("requests");
  expect(messageAgeNotice({ ...policy, managed: true })).toBeUndefined();
  expect(contentAgeNotice({ ...policy, status: 2, nsfwAllowed: false })).toBe("teen");
});

test("a console link asks to reconnect only when it misses voice transfer or perks", () => {
  const account = (type: string, id: string, twoWayLink: boolean) => ({ type, id, twoWayLink });
  const user = (premium_type: number) => ({ premium_type }) as Parameters<typeof reconnectUpsell>[1];
  expect(reconnectUpsell(account("xbox", "abc", true), user(0))).toBe("perks");
  expect(reconnectUpsell(account("xbox", "abc", false), user(2))).toBe("xbox");
  expect(reconnectUpsell(account("xbox", "123", true), user(0))).toBeUndefined();
  expect(reconnectUpsell(account("playstation", "abc", false), user(0))).toBe("playstation");
  expect(reconnectUpsell(account("steam", "abc", false), user(0))).toBeUndefined();
});

test("boosts included with Nitro cannot be canceled, bought ones can", () => {
  const slot = (id: string, guild?: string) => ({ id, canceled: false, cooldown_ends_at: null, premium_guild_subscription: guild ? { guild_id: guild } : null }) as BoostSlot;
  const plan = { subscription: { id: "1", status: 1, items: [nitro] } } as BoostPlanState;
  const counts = boostCounts([slot("1", "5"), slot("2")], plan);
  expect(counts.cancelable).toBe(false);
  expect(counts.byGuild.get("5")).toHaveLength(1);
  expect(counts.unused.map(({ id }) => id)).toEqual(["2"]);
  expect(boostCounts([slot("1"), slot("2"), slot("3")], plan).cancelable).toBe(true);
  expect(pauseLocked(undefined)).toBe(false);
});

test("Shuffle always shows another sample profile", () => {
  for (const preset of nitroPresets) for (const at of [0, 0.5, 0.999]) expect(shuffledPreset(preset, () => at)).not.toBe(preset);
});

test("ended server roles and other subscriptions stay out of the server memberships", () => {
  expect(roleMemberships([{ type: 2, status: 3 }, { type: 2, status: 4 }, { type: 1, status: 1 }])).toEqual([{ type: 2, status: 3 }]);
});
