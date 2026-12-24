import { t } from "@/i18n";
import { useDataRestrictions } from "../dataRestrictions";
import { getGuild, useGuildStore } from "../guild";
import { getGuildFolders, getGuildPositions, setting } from "../userSettings";
import { orderedFolders } from "./guildFolderOrder";
import { updateUserSettings } from "./misc";
import { restrictedServers } from "./privacy";

export type ActivityDefault = "ACTIVITY_STATUS_OFF" | "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS" | "ACTIVITY_STATUS_ON";
export type ProfileVisibility = "PROFILE_VISIBILITY_FRIENDS_AND_ALL_GUILDS" | "PROFILE_VISIBILITY_FRIENDS_AND_SMALL_GUILDS" | "PROFILE_VISIBILITY_FRIENDS_ONLY";

const ranks: Record<ActivityDefault, number> = { ACTIVITY_STATUS_ON: 0, ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS: 1, ACTIVITY_STATUS_OFF: 2 };
const equivalent: Record<ProfileVisibility, ActivityDefault> = {
  PROFILE_VISIBILITY_FRIENDS_AND_ALL_GUILDS: "ACTIVITY_STATUS_OFF",
  PROFILE_VISIBILITY_FRIENDS_AND_SMALL_GUILDS: "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS",
  PROFILE_VISIBILITY_FRIENDS_ONLY: "ACTIVITY_STATUS_ON",
};
const guildActivityTeenDefault = 8, largeGuild = 200;

export function activityDefault(): ActivityDefault {
  const value = setting("privacy", "defaultGuildsActivityRestrictedV2");
  if (typeof value === "string" && Object.hasOwn(ranks, value)) return value as ActivityDefault;
  return (useDataRestrictions.getState().teenDefaults & guildActivityTeenDefault) !== 0 ? "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS" : "ACTIVITY_STATUS_OFF";
}

export function sharesActivityByDefault(memberCount?: number) {
  const value = activityDefault();
  return value === "ACTIVITY_STATUS_OFF" || value === "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS" && !((memberCount ?? 0) > largeGuild);
}

export function profileVisibility(): ProfileVisibility {
  const value = setting("privacy", "profileVisibility");
  return typeof value === "string" && Object.hasOwn(equivalent, value) ? value as ProfileVisibility : "PROFILE_VISIBILITY_FRIENDS_AND_ALL_GUILDS";
}

export function orderedGuildIds(): string[] {
  return orderedFolders([...useGuildStore.getState().guilds.keys()], getGuildFolders(), getGuildPositions()).flatMap((folder) => folder.guildIds);
}

function restrictedActivity() {
  const ids = restrictedServers("activity");
  return new Set(useGuildStore.getState().unavailable.size ? ids : ids.filter((id) => getGuild(id)));
}

export interface ActivitySync { restricting: boolean; guildIds: string[]; activity?: ActivityDefault }

export function activitySync(previous: ActivityDefault, next: ActivityDefault): ActivitySync | undefined {
  if (previous === next) return;
  const restricting = ranks[next] < ranks[previous];
  const small = previous === "ACTIVITY_STATUS_ON" || next === "ACTIVITY_STATUS_ON";
  const scope = previous !== "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS" && next !== "ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS" ? "all" : small ? "small" : "large";
  const restricted = restrictedActivity();
  const guildIds = orderedGuildIds().filter((id) => {
    const guild = getGuild(id);
    if (!guild || restricted.has(id) === restricting) return false;
    if (scope === "all") return true;
    if (guild.member_count == null) return restricting;
    return scope === "large" ? guild.member_count > largeGuild : guild.member_count <= largeGuild;
  });
  const joined = (id: string) => Date.parse(getGuild(id)?.joined_at ?? "") || -Infinity;
  guildIds.sort((a, b) => { const first = joined(a), second = joined(b); return first === second ? 0 : second - first; });
  return guildIds.length ? { restricting, guildIds } : undefined;
}

export function profileActivitySync(previous: ProfileVisibility, next: ProfileVisibility): ActivitySync | undefined {
  const activity = equivalent[next], current = activityDefault();
  if (current === activity || ranks[equivalent[previous]] > ranks[activity] !== ranks[current] > ranks[activity]) return;
  const sync = activitySync(current, activity);
  return sync && { ...sync, activity };
}

export function applyActivitySync({ restricting, guildIds, activity }: ActivitySync, save = updateUserSettings) {
  return save(() => {
    const ids = restrictedActivity();
    for (const id of guildIds) {
      if (restricting) ids.add(id);
      else ids.delete(id);
    }
    return { privacy: { activityRestrictedGuildIds: [...ids], ...(activity && { defaultGuildsActivityRestrictedV2: activity }) } };
  });
}

export function setAllServerActivity(share: boolean, save = updateUserSettings) {
  return save(() => ({ privacy: { activityRestrictedGuildIds: share ? [] : orderedGuildIds() } }));
}

export function activitySyncCopy({ restricting, activity }: ActivitySync, setting: ActivityDefault | ProfileVisibility) {
  const name = t(settingNames[setting]).toLowerCase();
  return activity
    ? { name, title: restricting ? "eYDA7D" : "9jYwjo", body: restricting ? "c5/jDc" : "ajzh8S", confirm: restricting ? "6uPZV1" : "a9PIyD", done: restricting ? "AdpgML" : "Q7E+QF" } as const
    : { name, title: restricting ? "jRx1Aa" : "S0Y0bh", body: restricting ? "Fs96LO" : "GcoYX8", confirm: restricting ? "4DM5HJ" : "WRrDtI", done: restricting ? "AdpgML" : "Q7E+QF" } as const;
}

const settingNames = {
  ACTIVITY_STATUS_OFF: "FzgQna", ACTIVITY_STATUS_ON_FOR_LARGE_GUILDS: "1hvuGH", ACTIVITY_STATUS_ON: "fQc5la",
  PROFILE_VISIBILITY_FRIENDS_AND_ALL_GUILDS: "Boxc8R", PROFILE_VISIBILITY_FRIENDS_AND_SMALL_GUILDS: "YOIKBt", PROFILE_VISIBILITY_FRIENDS_ONLY: "u0nlJv",
} as const;
