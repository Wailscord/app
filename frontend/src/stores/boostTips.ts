import type { Guild } from "@/discord/types";
import { availableForPowerup, boostActivation, boostSKUs } from "@/views/guildSpace/boosts/model";
import { updateUserSettings } from "./actions/misc";
import type { GuildSpacePowerup, GuildSpacePowerupEntitlement } from "./guildSpace";
import { setting } from "./userSettings";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const [levelOne, levelTwo, levelThree] = boostSKUs.levels;
const [pets, flex, plants, bugs] = boostSKUs.badgePacks;
const levelTips: Readonly<Record<string, number>> = { [levelThree]: 7, [levelTwo]: 6, [levelOne]: 5 };
const onePerk = 8, severalPerks = 9;
const perkGroups: readonly (readonly string[])[] = [[boostSKUs.tag], [boostSKUs.roleStyles], [boostSKUs.vanity], [pets, flex], [plants, bugs], [boostSKUs.uploads]];
const nearlyReached: readonly (readonly [string, number])[] = [
  [levelOne, 1], [levelTwo, 2], [levelThree, 2], [boostSKUs.tag, 1], [boostSKUs.roleStyles, 1], [pets, 1], [flex, 1]];
const packVersions = { waveOne: 2, waveTwo: 4, uploads: 5 } as const;
const systemUser = "525479941211684874";

export interface BoostPerks { guild: Guild; powerups: ReadonlyMap<string, GuildSpacePowerup>; entitlements: readonly GuildSpacePowerupEntitlement[] }
const unlocked = ({ guild, entitlements }: BoostPerks, id: string) => boostActivation(guild, id, entitlements) !== "inactive";
const missingBoosts = (perks: BoostPerks, powerup: GuildSpacePowerup) => powerup.cost - availableForPowerup(perks.guild, powerup, perks.entitlements, perks.powerups);
const ready = (perks: BoostPerks, powerup: GuildSpacePowerup) => powerup.dependencies.every((id) => unlocked(perks, id));

export function newPerkVersion(perks: BoostPerks): number {
  if (perks.powerups.has(boostSKUs.uploads) && !unlocked(perks, boostSKUs.uploads)) return packVersions.uploads;
  if (![plants, bugs].some((id) => unlocked(perks, id))) return packVersions.waveTwo;
  return [pets, flex].some((id) => unlocked(perks, id)) ? 0 : packVersions.waveOne;
}
export function almostReached(perks: BoostPerks): { powerup: GuildSpacePowerup; missing: number }[] {
  return nearlyReached.flatMap(([id, limit]) => {
    const powerup = perks.powerups.get(id);
    if (!powerup || unlocked(perks, id) || !ready(perks, powerup)) return [];
    const missing = missingBoosts(perks, powerup);
    return missing > 0 && missing <= limit ? [{ powerup, missing }] : [];
  });
}
export type BoostNews = { kind: "reached"; powerup: GuildSpacePowerup; content: number } | { kind: "purchasable"; powerups: GuildSpacePowerup[]; content: number };
export function boostNews(perks: BoostPerks, dismissed: (content: number) => boolean): BoostNews | undefined {
  const level = [levelThree, levelTwo, levelOne].find((id) => perks.entitlements.some((entry) => entry.sku_id === id && entry.user_id !== systemUser));
  const reached = level && perks.powerups.get(level);
  if (reached && !dismissed(levelTips[reached.skuId])) return { kind: "reached", powerup: reached, content: levelTips[reached.skuId] };
  const powerups = perkGroups.flatMap((group) => group.some((id) => unlocked(perks, id)) ? [] : group.flatMap((id) => {
    const powerup = perks.powerups.get(id);
    return powerup && ready(perks, powerup) && missingBoosts(perks, powerup) <= 0 ? [powerup] : [];
  }));
  const content = powerups.length === 1 ? onePerk : severalPerks;
  return powerups.length && !dismissed(content) ? { kind: "purchasable", powerups, content } : undefined;
}

const guildPath = (guildId: string) => ["guilds", "guilds", guildId] as const;
function guildBytes(guildId: string): Uint8Array<ArrayBuffer> {
  const value = setting(...guildPath(guildId), "dismissedGuildContent");
  return typeof value === "string" ? Uint8Array.from(atob(value), (char) => char.charCodeAt(0)) : new Uint8Array();
}
export const guildTipDismissed = (guildId: string, content: number) => ((guildBytes(guildId)[content >> 3] ?? 0) & 1 << content % 8) !== 0;
export async function dismissGuildTip(guildId: string, content: number) {
  if (guildTipDismissed(guildId, content)) return;
  await updateUserSettings(() => {
    const before = guildBytes(guildId), bytes = new Uint8Array(Math.max(before.length, (content >> 3) + 1));
    bytes.set(before);
    bytes[content >> 3] |= 1 << content % 8;
    return { guilds: { guilds: { [guildId]: { dismissedGuildContent: btoa(String.fromCharCode(...bytes)) } } } };
  });
}

const almostTip = "678", newsTip = "529";
const elapsed = (at: unknown, wait: number) => at == null || Date.now() - Number(at) >= wait;
export function almostTipDue(guildId: string) {
  const path = [...guildPath(guildId), "guildDismissibleContentStates", almostTip] as const;
  return Number(setting(...path, "numTimesDismissed") ?? 0) < 5 && elapsed(setting(...path, "lastDismissedAtMs"), 30 * DAY);
}
export async function dismissAlmostTip(guildId: string) {
  await updateUserSettings(() => {
    const states = setting(...guildPath(guildId), "guildDismissibleContentStates");
    const times = Number(setting(...guildPath(guildId), "guildDismissibleContentStates", almostTip, "numTimesDismissed") ?? 0);
    return { guilds: { guilds: { [guildId]: { guildDismissibleContentStates: { ...(states && typeof states === "object" ? states : {}),
      [almostTip]: { lastDismissedAtMs: String(Date.now()), lastDismissedObjectId: "0", numTimesDismissed: times + 1 } } } } } };
  });
}
export const newsTipDue = () => elapsed(setting("userContent", "recurringDismissibleContentStates", newsTip, "lastDismissedAtMs"), 6 * HOUR);
export async function dismissNewsTip() {
  await updateUserSettings(() => {
    const states = setting("userContent", "recurringDismissibleContentStates");
    const times = Number(setting("userContent", "recurringDismissibleContentStates", newsTip, "numTimesDismissed") ?? 0);
    return { userContent: { recurringDismissibleContentStates: { ...(states && typeof states === "object" ? states : {}),
      [newsTip]: { lastDismissedVersion: 0, lastDismissedAtMs: String(Date.now()), lastDismissedObjectId: "0", numTimesDismissed: times + 1 } } } };
  });
}
