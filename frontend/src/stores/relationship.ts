import { RelationshipType, type Relationship, type User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { createMemo, defineStore, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { normalizeReady, type ReadyPayload } from "./normalize";
import { getCurrentUserId, getUser, upsertUser } from "./user";

export interface StoredRelationship extends Relationship {
  user_ignored?: boolean;
  origin_application_id?: string | null;
}

interface RelationshipState extends Versioned {
  relationships: Map<string, StoredRelationship>;
  gameFriends: Map<string, Set<string>>;
  gameRequests: Map<string, GameRequest>;
  ignored: Set<string>;
}

export const useRelationshipStore = defineStore<RelationshipState>(() => ({
  v: 0, relationships: new Map(), gameFriends: new Map(), gameRequests: new Map(), ignored: new Set(),
}));

const state = () => useRelationshipStore.getState();
const memo = createMemo<StoredRelationship[]>();

export const getRelationship = (userId: string): StoredRelationship | undefined => state().relationships.get(userId);
export const getRelationshipType = (userId: string) => state().relationships.get(userId)?.type ?? RelationshipType.NONE;
export const isFriend = (userId: string) => getRelationshipType(userId) === RelationshipType.FRIEND;
export const isBlocked = (userId: string) => getRelationshipType(userId) === RelationshipType.BLOCKED;
export const isIgnored = (userId: string) => !isBlocked(userId) && state().ignored.has(userId);
export const isBlockedOrIgnored = (userId: string) => isBlocked(userId) || isIgnored(userId);
export const getFriendNickname = (userId: string) => state().relationships.get(userId)?.nickname ?? null;
export const getRelationships = () => memo("all", [state().v], () => [...state().relationships.values()]);
export const getPendingIncomingCount = () =>
  getRelationships().filter((r) => r.type === RelationshipType.INCOMING_REQUEST && r.is_spam_request !== true && !state().ignored.has(r.id))
    .length;

export function isOtherRequest(r: StoredRelationship): boolean {
  return r.type === RelationshipType.INCOMING_REQUEST && (r.is_spam_request === true || r.user_ignored === true);
}

export function clearedOtherRequests(targets: readonly StoredRelationship[]) {
  const { relationships } = state();
  let changed = false;
  for (const target of targets) {
    if (relationships.get(target.id) !== target || !isOtherRequest(target)) continue;
    relationships.delete(target.id);
    changed = true;
  }
  if (changed) touch(useRelationshipStore);
}

export const useRelationship = (userId: string) => useRelationshipStore((s) => s.relationships.get(userId));
export const useRelationships = () => useRelationshipStore(() => getRelationships());
export const useIsIgnored = (userId: string) => useRelationshipStore(() => isIgnored(userId));

export const isGameFriend = (userId: string) => !!state().gameFriends.get(userId)?.size;

export function useGameFriendship(userId: string) {
  useRelationshipStore((s) => s.v);
  const { gameFriends, gameRequests } = state();
  const requests = [...gameRequests.values()].filter(({ id }) => id === userId);
  return {
    friends: [...gameFriends.get(userId) ?? []],
    incoming: requests.filter(({ type }) => type === RelationshipType.INCOMING_REQUEST),
    outgoing: requests.some(({ type }) => type === RelationshipType.OUTGOING_REQUEST),
  };
}

function setIgnored(userId: string, ignored: boolean): void {
  const s = state();
  if (ignored) s.ignored.add(userId);
  else s.ignored.delete(userId);
  const r = s.relationships.get(userId);
  if (r != null) s.relationships.set(userId, { ...r, user_ignored: ignored });
  touch(useRelationshipStore);
}

interface GameRelationship { id: string; application_id: string; type: number; since?: string; user?: User }
export interface GameRequest extends Pick<GameRelationship, "id" | "application_id" | "since"> {
  type: typeof RelationshipType.INCOMING_REQUEST | typeof RelationshipType.OUTGOING_REQUEST;
}

const gameKey = (id: string, app: string) => `${id}-${app}`;
export function currentGameRequest(target: GameRequest) {
  return state().gameRequests.get(gameKey(target.id, target.application_id)) === target &&
    !isBlockedOrIgnored(target.id) && !getRelationship(target.id)?.is_spam_request;
}

function updateGameFriend({ id, application_id, type, since, user }: GameRelationship) {
  if (!snowflake(id) || !snowflake(application_id) || id === getCurrentUserId() || (user && user.id !== id)) return;
  if (user) upsertUser(user);
  const { gameFriends: games, gameRequests } = state();
  const key = gameKey(id, application_id);
  if (type === RelationshipType.INCOMING_REQUEST || type === RelationshipType.OUTGOING_REQUEST) {
    gameRequests.set(key, { id, application_id, type, since });
  } else gameRequests.delete(key);
  const ids = games.get(id);
  if (type === RelationshipType.FRIEND) {
    if (ids) ids.add(application_id);
    else games.set(id, new Set([application_id]));
  } else if (ids?.delete(application_id) && !ids.size) games.delete(id);
}
on<GameRelationship>("GAME_RELATIONSHIP_ADD", (entry) => {
  updateGameFriend(entry);
  touch(useRelationshipStore);
});
on<Omit<GameRelationship, "type">>("GAME_RELATIONSHIP_REMOVE", (entry) => {
  updateGameFriend({ ...entry, type: RelationshipType.NONE });
  touch(useRelationshipStore);
});

on<ReadyPayload & { game_relationships?: GameRelationship[] }>("READY", (raw) => {
  const s = state();
  s.relationships.clear();
  s.gameFriends.clear();
  s.gameRequests.clear();
  for (const entry of raw.game_relationships ?? []) updateGameFriend(entry);
  s.ignored.clear();
  for (const r of normalizeReady(raw).relationships as StoredRelationship[]) {
    s.relationships.set(r.id, r);
    if (r.user_ignored === true) s.ignored.add(r.id);
  }
  touch(useRelationshipStore);
});

on<StoredRelationship>("RELATIONSHIP_ADD", (r) => {
  const prev = state().relationships.get(r.id);
  state().relationships.set(r.id, {
    ...r,
    user: r.user ?? prev?.user ?? getUser(r.id),
    user_ignored: r.user_ignored ?? state().ignored.has(r.id),
  });
  if (r.user_ignored != null) setIgnored(r.id, r.user_ignored);
  else touch(useRelationshipStore);
  if (r.type === RelationshipType.FRIEND && prev?.type === RelationshipType.OUTGOING_REQUEST) emit("FRIEND_REQUEST_ACCEPTED", { id: r.id });
});

on<StoredRelationship>("RELATIONSHIP_UPDATE", (r) => {
  const prev = state().relationships.get(r.id);
  if (prev == null) return;
  const next = { ...prev, type: r.type, since: r.since, nickname: r.nickname ?? null, origin_application_id: r.origin_application_id };
  if (r.note == null) delete next.note;
  else next.note = r.note;
  if (r.is_spam_request == null) delete next.is_spam_request;
  else next.is_spam_request = r.is_spam_request;
  state().relationships.set(r.id, next);
  if (r.user_ignored != null) setIgnored(r.id, r.user_ignored);
  else touch(useRelationshipStore);
});

on<{ id: string }>("RELATIONSHIP_REMOVE", (r) => {
  if (state().relationships.delete(r.id)) touch(useRelationshipStore);
});

on<{ userId: string; timestamp?: string }>("RELATIONSHIP_IGNORE_USER_SUCCESS", (d) => setIgnored(d.userId, true));
on<{ userId: string }>("RELATIONSHIP_UNIGNORE_USER_SUCCESS", (d) => setIgnored(d.userId, false));
