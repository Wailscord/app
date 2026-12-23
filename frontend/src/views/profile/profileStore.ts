import { useEffect } from "react";
import type { Member, User } from "@/discord/types";
import { fetchUserProfile, type UserProfile } from "@/stores/actions/misc";
import { fetchMutualFriends } from "@/stores/actions/people";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { getGuilds } from "@/stores/guild";
import { getGuildFolders, getGuildPositions } from "@/stores/userSettings";
import { batch, defineStore, touch } from "@/stores/core";
import { queueCodedLink, visibleLinkLookups } from "@/stores/codedLinks";
import { DiscordAPIError } from "@/stores/actions/messages";
import { snowflake } from "@/utils/snowflake";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId, upsertUser, upsertUsers } from "@/stores/user";
import { acceptProfileContent, discardProfileContent } from "./profileContent";

type View = "popout" | "modal";

interface ProfileEntry {
  type: View | "embed" | "activity";
  receivedAt?: number;
  profile?: UserProfile;
  refreshing?: boolean;
  failed?: boolean;
  loadingFriends?: boolean;
}

export const useProfileStore = defineStore(() => ({ v: 0, profiles: new Map<string, ProfileEntry>() }));

export function profilePronouns(profile: UserProfile | undefined, userPronouns: unknown, memberPronouns: unknown) {
  const main = profile?.user_profile?.pronouns;
  const guild = profile?.guild_member_profile?.pronouns;
  const globalValue = main === undefined ? userPronouns : main;
  const override = guild === undefined ? memberPronouns : guild;
  return {
    main: typeof globalValue === "string" ? globalValue : "",
    server: typeof override === "string" ? override : "",
  };
}

function imageHash(value: unknown, fallback: string | null | undefined) {
  return typeof value === "string" || value === null ? value : fallback ?? null;
}

export type ProfileImages = Record<"main" | "server", { avatar: string | null; banner: string | null }>;

export function profileImages(profile: UserProfile | undefined, user: User, member: Member | undefined): ProfileImages {
  return {
    main: {
      avatar: user.avatar,
      banner: imageHash(profile?.user_profile?.banner, user.banner),
    },
    server: {
      avatar: imageHash(profile?.guild_member?.avatar, member?.avatar),
      banner: imageHash(profile?.guild_member_profile?.banner, imageHash(profile?.guild_member?.banner, member?.banner)),
    },
  };
}

const profileKey = (userId: string, guildId: string | null | undefined) => `${userId}:${guildId ?? ""}`;

function sortMutualGuilds(profile: UserProfile) {
  const guilds = profile.mutual_guilds;
  if (!guilds?.length) return;
  const shared = new Map(guilds.map((guild) => [guild.id, guild]));
  const ids = getGuilds().filter((guild) => shared.has(guild.id)).map((guild) => guild.id);
  const ordered: typeof guilds = [];
  for (const folder of orderedFolders(ids, getGuildFolders(), getGuildPositions())) {
    for (const id of folder.guildIds) {
      const guild = shared.get(id);
      if (guild) ordered.push(guild);
    }
  }
  profile.mutual_guilds = ordered;
}

const userNames = new Intl.Collator(undefined, { sensitivity: "accent" });

function applyMutualFriends(profile: UserProfile, friends: User[]) {
  profile.mutual_friends = friends.sort((a, b) => userNames.compare(a.username, b.username));
  profile.mutual_friends_count = friends.length;
  upsertUsers(friends);
}

function receiveProfile(entry: ProfileEntry, profile: UserProfile) {
  sortMutualGuilds(profile);
  batch(() => {
    entry.profile = profile;
    entry.receivedAt = Date.now();
    entry.refreshing = false;
    upsertUser(profile.user);
    acceptProfileContent(profile);
    if (profile.mutual_friends) applyMutualFriends(profile, profile.mutual_friends);
    touch(useProfileStore);
  });
}

const pendingLinks = visibleLinkLookups();
const minute = 60_000;
let windowStart = 0, lookups = 0, pausedUntil = 0, backoff = minute;
on(["LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  windowStart = lookups = pausedUntil = 0;
  backoff = minute;
});

function lookupAllowed(now: number) {
  return now >= pausedUntil && (lookups < 50 || now - windowStart >= 10 * minute);
}

export function watchProfileLink(userId: string, guildId: string | undefined, visible: () => boolean, type: "embed" | "activity" = "embed") {
  if (!snowflake(userId) || guildId != null && !snowflake(guildId) || !getCurrentUserId() || !visible()) return;
  const key = profileKey(userId, guildId);
  const { profiles } = useProfileStore.getState();
  const cached = profiles.get(key);
  if (cached?.refreshing || cached?.type === "modal" || (type === "activity" && cached?.profile && !cached.failed)) return;
  if ((type === "activity" || cached?.type !== "activity") && Date.now() - (cached?.receivedAt ?? -Infinity) < minute) return;
  if (!lookupAllowed(Date.now())) return;
  return pendingLinks.watch(`${key}:${type}`, visible, (signal, shown) => {
    const current = () => profiles === useProfileStore.getState().profiles && shown() &&
      (profiles.get(key) === cached || type === "embed" && profiles.get(key)?.type === "activity");
    return resolveLink(key, userId, guildId, cached, signal, current, type);
  });
}

async function resolveLink(key: string, userId: string, guildId: string | undefined, cached: ProfileEntry | undefined,
  signal: AbortSignal, current: () => boolean, type: "embed" | "activity") {
  const { profiles } = useProfileStore.getState();
  try {
    const profile = await queueCodedLink(signal, async () => {
      if (!current()) return;
      const now = Date.now();
      if (!lookupAllowed(now)) return;
      if (now - windowStart >= 10 * minute) { windowStart = now; lookups = 0; }
      lookups++;
      return fetchUserProfile(userId, { type, guildId, signal });
    });
    if (!profile || !current()) return;
    backoff = minute;
    const entry: ProfileEntry = { type };
    profiles.set(key, entry);
    receiveProfile(entry, profile);
  } catch (error) {
    if (!current()) return;
    if (error instanceof DiscordAPIError && error.status === 429) {
      const retry = error.body.retry_after;
      const delay = retry != null && retry > 0 ? retry * 1000 : backoff;
      if (!retry) backoff = Math.min(60 * minute, backoff * 2);
      pausedUntil = Math.max(pausedUntil, Date.now() + Math.min(delay, 60 * minute));
    }
    profiles.set(key, { type, profile: cached?.profile, failed: true, receivedAt: Date.now() });
    touch(useProfileStore);
  }
}

export async function loadProfile(userId: string, guildId: string | null | undefined, bot: boolean, type: View) {
  const key = profileKey(userId, guildId);
  const { profiles } = useProfileStore.getState();
  const cached = profiles.get(key);
  if (cached && !cached.failed && cached.type !== "activity" && (type === "popout" || cached.type === "modal")) return;
  const request: ProfileEntry = { type, profile: cached?.profile, refreshing: true };
  profiles.set(key, request);
  touch(useProfileStore);
  const current = () => useProfileStore.getState().profiles.get(key) === request;
  try {
    const profile = await fetchUserProfile(userId, { guildId: guildId ?? undefined, bot, type });
    if (!current()) return;
    request.loadingFriends = type === "modal" && !bot && userId !== getCurrentUserId() &&
      profile.mutual_friends == null && (profile.mutual_friends_count ?? 0) > 0;
    receiveProfile(request, profile);
    if (!request.loadingFriends) return;
    const friends = await fetchMutualFriends(userId);
    if (!current()) return;
    batch(() => {
      request.loadingFriends = false;
      request.profile = { ...profile };
      applyMutualFriends(request.profile, friends);
      touch(useProfileStore);
    });
  } catch (err) {
    if (!current()) return;
    console.warn("[profile] fetch failed", userId, err);
    request.loadingFriends = false;
    request.failed = true;
    request.refreshing = false;
    touch(useProfileStore);
  }
}

export function useUserProfile(userId: string, guildId: string | null | undefined, o: { bot?: boolean; type?: View | "cached" } = {}) {
  const key = profileKey(userId, guildId);
  const profiles = useProfileStore((s) => s.profiles);
  const profile = useProfileStore((s) => s.profiles.get(key)?.profile);
  const failed = useProfileStore((s) => s.profiles.get(key)?.failed);
  const loadingFriends = useProfileStore((s) => s.profiles.get(key)?.loadingFriends);
  const missing = useProfileStore((s) => !s.profiles.has(key));
  const { bot = false, type = "popout" } = o;
  const refreshing = useProfileStore((s) => {
    const entry = s.profiles.get(key);
    return type === "modal" && (entry?.type !== "modal" || entry.refreshing);
  });
  useEffect(() => {
    if (type !== "cached" && profiles === useProfileStore.getState().profiles && getCurrentUserId() != null) void loadProfile(userId, guildId, bot, type);
  }, [userId, guildId, profiles, bot, type, missing]);
  return { profile, failed, loadingFriends, loading: (profile == null || !!refreshing) && !failed };
}

on(["READY", "AUTH_SESSION_CHANGE"], () => useProfileStore.setState({ profiles: new Map() }));

function invalidateProfile(id: string) {
  discardProfileContent(id);
  const { profiles } = useProfileStore.getState();
  const prefix = `${id}:`;
  pendingLinks.cancelAll(prefix);
  let changed = false;
  for (const key of profiles.keys()) {
    if (key.startsWith(prefix)) {
      profiles.delete(key);
      changed = true;
    }
  }
  if (changed) touch(useProfileStore);
}

on<{ user: { id: string } }>("USER_PROFILE_UPDATE", ({ user }) => invalidateProfile(user.id));
on<{ id: string }>(["RELATIONSHIP_ADD", "RELATIONSHIP_REMOVE", "RELATIONSHIP_UPDATE"], ({ id }) => invalidateProfile(id));
on<{ userId: string }>(["RELATIONSHIP_IGNORE_USER_SUCCESS", "RELATIONSHIP_UNIGNORE_USER_SUCCESS"], ({ userId }) => invalidateProfile(userId));
on("USER_CONNECTIONS_UPDATE", () => {
  const id = getCurrentUserId();
  if (id) invalidateProfile(id);
});
on<{ unavailable?: boolean }>("GUILD_DELETE", ({ unavailable }) => {
  if (!unavailable) {
    pendingLinks.cancelAll();
    discardProfileContent();
    useProfileStore.setState({ profiles: new Map() });
  }
});
