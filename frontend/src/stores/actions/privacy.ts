import { readJSON, writeJSON } from "../core";
import { on } from "../dispatcher";
import { familyIsManaged } from "../familyCenter";
import { getGuild, useGuildStore } from "../guild";
import { getCurrentUser, useCurrentUser } from "../user";
import { setting, useUserSetting } from "../userSettings";
import { requiresDMVerification, useDataRestrictions } from "../dataRestrictions";
import { updateUserSettings } from "./misc";

export const FriendSource = { friends: 2, servers: 4, everyone: 14 } as const;
export type FriendSource = keyof typeof FriendSource;

export function friendSources() {
  const value = setting("privacy", "friendSourceFlags");
  return typeof value === "number" ? value : FriendSource.everyone;
}

export function setFriendSource(source: FriendSource, allow: boolean, save = updateUserSettings) {
  return save(() => {
    if (familyIsManaged()) throw new Error("A parent or guardian manages friend requests.");
    const flags = friendSources();
    const mask = FriendSource[source];
    const next = source === "everyone" ? (flags & ~mask) | (allow ? mask : 6) : allow ? flags | mask : flags & ~(mask | 8);
    return { privacy: { friendSourceFlags: next >>> 0 } };
  });
}

export function useHideFriendRequestNotes() {
  const me = useCurrentUser();
  const hidden = useUserSetting(() => setting("privacy", "hideFriendRequestNotes"));
  return typeof hidden === "boolean" ? hidden : me?.nsfw_allowed === false;
}

export function spamFilter() {
  const value = setting("textAndImages", "dmSpamFilterV2");
  if (value === "DISABLED" || value === "NON_FRIENDS" || value === "FRIENDS_AND_NON_FRIENDS") return value;
  if (getCurrentUser()?.nsfw_allowed === false && (useDataRestrictions.getState().teenDefaults & 16) !== 0) return "FRIENDS_AND_NON_FRIENDS";
  const legacy = setting("textAndImages", "dmSpamFilter");
  return legacy === 0 ? "DISABLED" : legacy === 2 ? "FRIENDS_AND_NON_FRIENDS" : "NON_FRIENDS";
}

const defaults = { messages: "defaultGuildsRestrictedV2", requests: "defaultMessageRequestRestricted" };
const lists = {
  messages: "restrictedGuildIds", requests: "messageRequestRestrictedGuildIds",
  activity: "activityRestrictedGuildIds", joining: "activityJoiningRestrictedGuildIds",
};
export type DMSetting = keyof typeof defaults;
type ServerSetting = keyof typeof lists;

export function restrictedServers(key: ServerSetting): readonly string[] {
  const value = setting("privacy", lists[key]);
  return Array.isArray(value) ? value : [];
}

export function dmDefaultRestricted() {
  return (setting("privacy", defaults.messages) ?? setting("privacy", "defaultGuildsRestricted")) === true;
}

export function messagePermissions(guildId: string | null) {
  const { teenDefaults } = useDataRestrictions.getState();
  const status = getCurrentUser()?.age_verification_status;
  const forced = (status === 2 || status === 5) && (teenDefaults & 4) !== 0;
  const confirmAge = requiresDMVerification();
  const locked = !guildId && familyIsManaged();
  const messages = guildId ? !restrictedServers("messages").includes(guildId) : !dmDefaultRestricted();
  const filter = guildId ? !restrictedServers("requests").includes(guildId) : !setting("privacy", defaults.requests);
  return { messages, locked, requests: forced || ((messages || locked) && filter), forced, confirmAge };
}

export function setServerPermission(guildId: string, key: ServerSetting, allow: boolean, save = updateUserSettings) {
  return save(() => {
    if (!getGuild(guildId)) throw new Error("This server is no longer available.");
    if (key === "requests") checkRequests(guildId, allow);
    const { guilds, unavailable } = useGuildStore.getState();
    const ids = new Set<string>();
    for (const id of restrictedServers(key)) {
      if (unavailable.size || guilds.has(id)) ids.add(id);
    }
    if (allow) ids.delete(guildId);
    else ids.add(guildId);
    return { privacy: { [lists[key]]: [...ids] } };
  });
}

export function setJoinPermissions(guildId: string, messages: boolean, activity: boolean) {
  return updateUserSettings(() => {
    const privacy: Record<string, string[]> = {};
    for (const [key, allow] of [["messages", messages], ["activity", activity]] as const) {
      const ids = restrictedServers(key);
      if (ids.includes(guildId) === allow) privacy[lists[key]] = allow ? ids.filter((id) => id !== guildId) : [...ids, guildId];
    }
    return { privacy };
  });
}

export function setMessageDefault(key: DMSetting, allow: boolean, existing: boolean, save = updateUserSettings) {
  return save(() => {
    if (familyIsManaged()) throw new Error("A parent or guardian manages messaging defaults.");
    if (key === "requests") checkRequests(null, allow);
    const privacy: Record<string, unknown> = { [defaults[key]]: !allow };
    if (existing) {
      const { guilds, unavailable } = useGuildStore.getState();
      if (allow) {
        privacy[lists[key]] = [];
      } else {
        const ids = [...guilds.keys()];
        for (const id of unavailable) if (!guilds.has(id)) ids.push(id);
        privacy[lists[key]] = ids;
      }
    }
    return { privacy };
  });
}

export function setSponsoredData(key: "dropsOptedOut" | "quests3pDataOptedOut", enabled: boolean, save = updateUserSettings) {
  return save(() => {
    if (familyIsManaged() || useDataRestrictions.getState().adsDisabled ||
      (key === "quests3pDataOptedOut" && setting("privacy", "dropsOptedOut") === true)) {
      throw new DOMException("This data setting is no longer available", "AbortError");
    }
    return { privacy: { [key]: !enabled } };
  });
}

function checkRequests(guildId: string | null, allow: boolean) {
  const { messages, forced, confirmAge } = messagePermissions(guildId);
  if (!messages || forced || (!allow && confirmAge)) throw new Error("You can’t change message requests right now.");
}

const upsellKey = "dmSettingsUpsellLastShown";
on<{ guild_id: string }>("DM_SETTINGS_UPSELL_SHOW", ({ guild_id }) => {
  const last = readJSON<number | null>(upsellKey, null), now = Date.now();
  if (typeof last === "number" && now - last <= 604_800_000) return;
  writeJSON(upsellKey, now);
  void import("@/views/guilds/DMSettingsUpsell").then(({ openDMSettingsUpsell }) => openDMSettingsUpsell(guild_id),
    (error: unknown) => console.error("[privacy] server message prompt failed", error));
});
