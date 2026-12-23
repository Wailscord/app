import type { Guild } from "@/discord/types";
import type { GuildSpacePowerup, GuildSpacePowerupEntitlement } from "@/stores/guildSpace";
import { boostActivation, boostSKUs } from "./model";

export const badgeGroup = "guildTagsBadgePacks";
const [pets, flex, plants, bugs] = boostSKUs.badgePacks;
const badgeOrder = [bugs, pets, plants, flex];

export function featuredPerks(items: ReadonlyMap<string, GuildSpacePowerup>) {
  const perks: GuildSpacePowerup[] = [];
  for (const item of items.values()) {
    if (item.type === "perk" && item.skuId !== boostSKUs.theme && item.skuId !== boostSKUs.vanity && !badgeOrder.some((id) => id === item.skuId)) {
      perks.unshift(item);
    }
  }
  return perks.slice(0, 6);
}

export function badgeSummary(guild: Guild, packs: readonly GuildSpacePowerup[], entitlements: readonly GuildSpacePowerupEntitlement[]) {
  let spent = 0, minimum = Infinity, total = 0, active = false;
  let expiry: string | undefined;
  for (const pack of packs) {
    const state = boostActivation(guild, pack.skuId, entitlements);
    if (state !== "inactive") active = true;
    if (state === "powerup") spent += pack.cost;
    minimum = Math.min(minimum, pack.cost);
    total += pack.cost;
    const end = entitlements.find((entry) => entry.sku_id === pack.skuId)?.ends_at;
    if (end && (!expiry || Date.parse(end) < Date.parse(expiry))) expiry = end;
  }
  return { active, expiry, cost: active ? spent : minimum, more: !active && total > minimum };
}

export function boostCatalog(items: ReadonlyMap<string, GuildSpacePowerup>) {
  const levels: GuildSpacePowerup[] = [];
  const perks: (GuildSpacePowerup | typeof badgeGroup)[] = [];
  const packs: GuildSpacePowerup[] = [];
  for (const id of badgeOrder) {
    const pack = items.get(id);
    if (pack?.type === "perk") packs.push(pack);
  }
  for (const item of items.values()) {
    if (item.type === "level") levels.push(item);
    else if (item.skuId === boostSKUs.theme) perks.unshift(item);
    else if (!packs.includes(item)) perks.push(item);
  }
  if (packs.length) {
    const tag = perks.findIndex((item) => item !== badgeGroup && item.skuId === boostSKUs.tag);
    perks.splice(tag === -1 ? perks.length : tag + 1, 0, badgeGroup);
  }
  return { levels, perks, packs };
}

export function selectedListing(items: ReadonlyMap<string, GuildSpacePowerup>, packs: readonly GuildSpacePowerup[], id?: string) {
  if (id === badgeGroup || packs.some((pack) => pack.skuId === id)) return packs.length ? badgeGroup : undefined;
  if (id && items.has(id)) return id;
}
