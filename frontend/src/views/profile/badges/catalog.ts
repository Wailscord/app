import { api } from "@/stores/actions/messages";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";
import { badgeId, parseCatalog, type DirectoryBadge } from "./directory";

const HOUR = 3_600_000, LIMIT = 50;
interface Catalog { badges: DirectoryBadge[]; fetched: number; failed?: boolean }

const useCatalogs = defineStore(() => ({ v: 0, users: new Map<string, Catalog>(), pending: new Set<string>() }));
on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE"], () => useCatalogs.setState(({ v }) => ({ v: v + 1, users: new Map(), pending: new Set() })));

export async function loadUserBadges(userId: string, retry = false) {
  const { users, pending } = useCatalogs.getState();
  const known = users.get(userId);
  if (pending.has(userId) || !retry && known && Date.now() - known.fetched < HOUR) return;
  pending.add(userId);
  let next: Catalog;
  try { next = { badges: parseCatalog(await api<unknown>("GET", `/users/${userId === getCurrentUserId() ? "@me" : userId}/badges`)), fetched: Date.now() }; }
  catch { next = { badges: known?.badges ?? [], fetched: Date.now(), failed: true }; }
  pending.delete(userId);
  if (useCatalogs.getState().users !== users) return;
  users.delete(userId);
  users.set(userId, next);
  for (const id of users.keys()) {
    if (users.size <= LIMIT) break;
    users.delete(id);
  }
  touch(useCatalogs);
}

export function useUserBadges(userId: string | undefined) {
  return useCatalogs(({ users }) => userId == null ? undefined : users.get(userId));
}

const legacy: Record<string, number> = {
  premium: badgeId.nitro, partner: 2, certified_moderator: 3, hypesquad: 4, hypesquad_house_1: 5, hypesquad_house_2: 6, hypesquad_house_3: 7,
  bug_hunter_level_1: 8, bug_hunter_level_2: 9, verified_developer: 10, early_supporter: 11, legacy_username: 13, quest_completed: badgeId.quests,
  april_fools_2026: badgeId.april, orb_profile_badge: badgeId.orbs, gifting: badgeId.gifting, streaming: badgeId.streaming,
  game_time: badgeId.gameTime, game_variety: badgeId.gameVariety, orb_void: badgeId.void,
};

export function profileBadgeId(id: string): number | undefined {
  if (id.startsWith("staff")) return badgeId.staff;
  if (id.startsWith("premium_tenure_")) return badgeId.nitro;
  if (id.startsWith("guild_booster_")) return badgeId.booster;
  return Object.hasOwn(legacy, id) ? legacy[id] : undefined;
}
