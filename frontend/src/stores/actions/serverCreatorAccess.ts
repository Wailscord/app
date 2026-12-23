import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import type { Guild } from "@/discord/types";
import { monetizationEnabled } from "@/utils/monetizationEnabled";
import { Permissions } from "@/utils/permissions";
import { useAccess } from "../channelAccess";
import { defineStore, readJSON, touch, writeJSON } from "../core";
import { on } from "../dispatcher";
import { getGuild } from "../guild";
import { canUseMemberPages } from "../guildPages";
import { useLurkingStore } from "../lurking";
import { can } from "../permission";
import { getCurrentUser, getCurrentUserId, useUserStore } from "../user";
import { privatePanelSession } from "./privatePanelSession";
import type { CreatorSection } from "./serverCreator";

export const ownershipPending = "CREATOR_MONETIZABLE_PENDING_NEW_OWNER_ONBOARDING";
const restricted = "CREATOR_MONETIZABLE_RESTRICTED";
const useRestrictions = defineStore(() => ({ v: 0, byGuild: new Map<string, readonly string[]>() }));
const loading = new Map<string, Promise<void>>();
const seen = new Set<string>();
const key = (id: string) => `wailscord-creator-onboarding:${getCurrentUserId()}:${id}`;

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  seen.clear();
  loading.clear();
  useRestrictions.getState().byGuild.clear();
  touch(useRestrictions);
});
on<{ id: string }>(["GUILD_UPDATE", "GUILD_DELETE", "GUILD_CREATE"], ({ id }) => {
  if (!id || getGuild(id)?.features.includes(restricted)) return;
  loading.delete(id);
  if (useRestrictions.getState().byGuild.delete(id)) touch(useRestrictions);
});

export function isCreatorSection(id: string): id is CreatorSection {
  return id === "subscriptions" || id === "products" || id === "promo";
}

export function rememberCreatorOnboarding(id: string) {
  if (!creatorAccess(id, true)?.subscriptions) return;
  seen.add(id);
  writeJSON(key(id), true);
}

function admin(guild: Guild) {
  return !guild.features.includes("CREATOR_MONETIZABLE_DISABLED") && canUseMemberPages(guild.id) && can(Permissions.ADMINISTRATOR, guild);
}

export function creatorAccess(id: string, entry = false) {
  const guild = getGuild(id);
  if (!guild || !admin(guild)) return;
  const owner = getCurrentUserId() === guild.owner_id;
  const hasRestrictions = guild.features.includes(restricted);
  const restrictions = hasRestrictions ? useRestrictions.getState().byGuild.get(id) : undefined;
  const locked = hasRestrictions && (restrictions == null || restrictions.includes("SETTINGS_READ_ONLY"));
  if (locked && !owner) return;
  const enabled = monetizationEnabled(guild);
  const community = guild.features.includes("COMMUNITY");
  if (!enabled && !(owner && community && (getCurrentUser()?.store_country?.country ?? useUserStore.getState().countryCode) === "US")) return;
  const existing = enabled || guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED");
  const pending = guild.features.includes(ownershipPending);
  return { owner, enabled, pending, readOnly: locked || pending, restricted: hasRestrictions,
    reapplicationDisabled: !!restrictions?.includes("REAPPLICATION_DISABLED"),
    subscriptions: existing || entry || seen.has(id) || readJSON<boolean>(key(id), false) === true,
    products: existing && (community || guild.features.includes("GUILD_PRODUCTS")), promo: existing };
}
export type CreatorAccess = NonNullable<ReturnType<typeof creatorAccess>>;

export function needsCreatorDecision(id: string) {
  const guild = getGuild(id);
  return !!guild && guild.features.includes(restricted) && !useRestrictions.getState().byGuild.has(id) &&
    monetizationEnabled(guild) && admin(guild) && guild.owner_id !== getCurrentUserId();
}

export function loadCreatorRestrictions(id: string) {
  const guild = getGuild(id);
  if (!guild?.features.includes(restricted) || !admin(guild) || !useUserStore.getState().authSession ||
    !useLurkingStore.getState().connected || useRestrictions.getState().byGuild.has(id)) return;
  const previous = loading.get(id);
  if (previous) return previous;
  const session = privatePanelSession(() => loading.has(id));
  const task = Promise.resolve().then(async () => {
    if (loading.get(id) !== task) return;
    const result = await session.request<{ restrictions: unknown }>("GET", `/guilds/${id}/creator-monetization/restrictions`);
    const current = getGuild(id);
    if (loading.get(id) !== task || !current?.features.includes(restricted) || !admin(current)) return;
    if (!Array.isArray(result?.restrictions) || !result.restrictions.every((v) => typeof v === "string")) {
      throw new Error("Invalid monetization restrictions");
    }
    useRestrictions.getState().byGuild.set(id, result.restrictions);
    touch(useRestrictions);
  }).finally(() => { if (loading.get(id) === task) loading.delete(id); });
  loading.set(id, task);
  return task;
}

export function useCreatorAccess(id: string) {
  const select = useShallow(() => creatorAccess(id));
  useRestrictions(select);
  const access = useAccess(() => select(undefined));
  const eligible = useAccess(() => {
    const guild = getGuild(id);
    return !!guild && guild.features.includes(restricted) && admin(guild);
  });
  const generation = useLurkingStore((s) => s.generation);
  useEffect(() => {
    if (eligible) void loadCreatorRestrictions(id)?.catch(() => { });
  }, [eligible, generation, id]);
  return access;
}
