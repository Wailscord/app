import { announce } from "@/components/common/announce";
import { RelationshipType, type Relationship } from "@/discord/types";
import { t } from "@/i18n";
import { on } from "../dispatcher";
import { useLurkingStore } from "../lurking";
import { clearedOtherRequests, currentGameRequest, getRelationship, getRelationships, isOtherRequest, useRelationshipStore, type GameRequest } from "../relationship";
import { getUser, useUserStore } from "../user";
import { userTag } from "@/utils/names";
import { removeSuggestion } from "../startupFacts";
import { api, DiscordAPIError, requestInSession } from "./messages";
import { surveyAction } from "../surveys";

const path = "/users/@me/relationships";

function session() {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  return () => {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    if (!currentUserId || currentUserId !== user.currentUserId || authSession !== user.authSession ||
      !gateway.connected || generation !== gateway.generation) throw new DOMException("The Discord session changed", "AbortError");
  };
}

interface Change {
  method: "POST" | "PUT" | "DELETE";
  userId?: string;
  game?: Pick<GameRequest, "id" | "application_id">;
  location?: string;
  body?: Record<string, unknown>;
  query?: Record<string, string[]>;
  beforeWrite?: () => void;
  signal?: AbortSignal;
}

async function write({ method, userId, game, location, body, query, beforeWrite, signal }: Change, current = session()) {
  const url = game ? `/users/@me/game-relationships/${game.id}/${game.application_id}` : userId == null ? path : `${path}/${userId}`;
  const context = location == null ? undefined : { location };
  const result = await requestInSession(method, url, body, query, { context }, signal, () => {
    current();
    beforeWrite?.();
  });
  current();
  if (result.status < 200 || result.status >= 300) throw new DiscordAPIError(result.status, {});
}

export function sendFriendRequest(tag: string, location: string, note?: string, signal?: AbortSignal) {
  const [username, discriminator] = tag.split("#");
  const body: Record<string, unknown> = { username, discriminator: discriminator == null ? null : Number(discriminator) };
  if (note) body.note = note;
  return write({ method: "POST", location, body, signal }).then((result) => { surveyAction("friend_request_sent"); return result; });
}

async function explained<T>(userId: string, action: Promise<T>, current: () => void, block = false): Promise<T> {
  try { return await action; }
  catch (error) {
    if (error instanceof DOMException && error.name === "AbortError" || error instanceof DiscordAPIError && error.code === 80013) throw error;
    current();
    const user = getUser(userId);
    const { showRequestError } = await import("@/views/friends/requestError");
    showRequestError(error, user ? userTag(user) : "", block);
    throw new DOMException("Already explained", "AbortError");
  }
}

function sameTarget(id: string, target = getRelationship(id)) {
  return () => {
    if (!/^[1-9]\d{0,19}$/.test(id) || target !== getRelationship(id)) {
      throw new DOMException("The relationship changed", "AbortError");
    }
  };
}

export function blockUser(userId: string, location?: string, assertCurrent?: () => void) {
  const check = sameTarget(userId);
  const current = session();
  return explained(userId, write({ method: "PUT", userId, location, body: { type: RelationshipType.BLOCKED },
    beforeWrite() { check(); assertCurrent?.(); } }, current), current, true).then((result) => { surveyAction("user_blocked"); return result; });
}

const REMOVED: Partial<Record<number, "vGSLa2" | "pLUaxR">> = {
  [RelationshipType.FRIEND]: "vGSLa2", [RelationshipType.INCOMING_REQUEST]: "pLUaxR", [RelationshipType.OUTGOING_REQUEST]: "pLUaxR",
};

export async function removeRelationship(userId: string, location?: string, assertCurrent?: () => void) {
  const check = sameTarget(userId), result = REMOVED[getRelationship(userId)?.type ?? 0];
  await write({ method: "DELETE", userId, location, beforeWrite() { check(); assertCurrent?.(); } });
  if (result) announce(t(result));
}

export async function addFriend(userId: string, location: string, assertCurrent?: () => void, fromSuggestion = false) {
  const target = getRelationship(userId);
  if (target && target.type !== RelationshipType.NONE && target.type !== RelationshipType.IMPLICIT) {
    throw new DOMException("The relationship changed", "AbortError");
  }
  const check = sameTarget(userId, target);
  const current = session();
  await explained(userId, write({ method: "PUT", userId, location, body: fromSuggestion ? { from_friend_suggestion: true } : {},
    beforeWrite() { check(); assertCurrent?.(); } }, current), current);
  surveyAction(target?.type === RelationshipType.INCOMING_REQUEST ? "friend_request_accepted" : "friend_request_sent");
}

const responding = new WeakSet<GameRequest>();

export async function respondToGameRequest(target: GameRequest, accept: boolean) {
  const current = session();
  const beforeWrite = () => {
    if (!currentGameRequest(target) || (accept && target.type !== RelationshipType.INCOMING_REQUEST)) {
      throw new DOMException("The game relationship changed", "AbortError");
    }
  };
  if (responding.has(target)) throw new DOMException("Already responding", "AbortError");
  responding.add(target);
  try {
    await write({ method: accept ? "PUT" : "DELETE", game: target,
      body: accept ? { type: RelationshipType.FRIEND } : undefined, beforeWrite }, current);
    current();
    announce(t(accept ? "taJiuc" : "XMf21q"));
  } finally { responding.delete(target); }
}

export async function removeGameFriend(userId: string, applicationId: string) {
  const current = session();
  await write({ method: "DELETE", game: { id: userId, application_id: applicationId }, beforeWrite() {
    if (!useRelationshipStore.getState().gameFriends.get(userId)?.has(applicationId)) throw new DOMException("The game relationship changed", "AbortError");
  } }, current);
  current();
  announce(t("zRf8cO"));
}

let strangers = new WeakMap<Relationship, number>();
on(["AUTH_SESSION_CHANGE", "LOGOUT"], () => { strangers = new WeakMap(); });
const accepting = new WeakSet<Relationship>();
export async function acceptFriendRequest(target: Relationship, location: string, onSuccess?: () => void) {
  const userId = target.id;
  if (target.type !== RelationshipType.INCOMING_REQUEST || accepting.has(target)) return;
  const current = session(), beforeWrite = sameTarget(userId, target);
  async function send(confirmed: boolean) {
    await explained(userId, write({ method: "PUT", userId, location, beforeWrite, body: { confirm_stranger_request: confirmed } }, current), current);
    current();
    surveyAction("friend_request_accepted");
    announce(t("3goNa5"));
    onSuccess?.();
  }
  accepting.add(target);
  try {
    if ((strangers.get(target) ?? 0) <= Date.now()) {
      try { return await send(false); }
      catch (error) {
        if (!(error instanceof DiscordAPIError) || error.code !== 80013 || error.status < 400 || error.status >= 500) throw error;
        current();
        beforeWrite();
        strangers.set(target, Date.now() + 300_000);
      }
    }
    const { confirmStranger } = await import("@/views/friends/confirmStranger");
    if (await confirmStranger(() => { current(); beforeWrite(); })) await send(true);
  } finally { accepting.delete(target); }
}

export async function ignoreSuggestion(userId: string) {
  await api("DELETE", `/friend-suggestions/${userId}`);
  removeSuggestion(userId);
}

export async function clearIncomingRequests() {
  try {
    await write({ method: "DELETE", query: { relationship_type: [String(RelationshipType.INCOMING_REQUEST)] } });
  } catch (error) {
    announce(t("n6Jo3E"));
    throw error;
  }
  clearedOtherRequests(getRelationships().filter((row) => row.type === RelationshipType.INCOMING_REQUEST));
}

export async function clearOtherRequests(targets: readonly Relationship[], signal: AbortSignal) {
  const expected = new Set(targets);
  function beforeWrite() {
    const requests = getRelationships().filter(isOtherRequest);
    if (targets.length < 2 || requests.length !== targets.length || requests.some((r) => !expected.has(r))) {
      throw new DOMException("The pending requests changed", "AbortError");
    }
  }
  await write({ method: "DELETE", query: { relationship_type: [String(RelationshipType.INCOMING_REQUEST)] },
    body: { filters: [1, 2] }, beforeWrite, signal });
  clearedOtherRequests(targets);
}
