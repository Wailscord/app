import { Browser } from "@wailsio/runtime";
import type { ConnectionData } from "@/discord/connections";
import { RelationshipType, type User } from "@/discord/types";
import { t } from "@/i18n";
import { isMock, proxied } from "@/platform/native";
import { discordMediaURL, safeURL } from "@/utils/externalURL";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "../dispatcher";
import { getUserExperimentBucket } from "../experiments";
import { useLurkingStore } from "../lurking";
import { getRelationshipType, isIgnored } from "../relationship";
import { getCurrentUser, useUserStore } from "../user";
import { api, requestInSession } from "./messages";

export const steamFriendExperiment = "2026-12-steam-friend-matching-desktop";
const experimentId = murmurhash3(steamFriendExperiment);
const connections = "/users/@me/connections";

export function steamAvailable(bucket: number, age: number | null | undefined) {
  return (bucket === 1 || bucket === 2 || bucket === 3) && age !== 2 && age !== 5;
}

export function steamSession(signal: AbortSignal) {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  function check() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    if (signal.aborted || !gateway.connected || gateway.generation !== generation || !currentUserId || user.currentUserId !== currentUserId ||
      user.authSession !== authSession || hidePersonalInformation(useStreamerMode.getState()) ||
      !steamAvailable(getUserExperimentBucket(experimentId), getCurrentUser()?.age_verification_status)) {
      throw new DOMException("The Steam search ended", "AbortError");
    }
  }
  return { signal, currentUserId, check };
}
type Session = ReturnType<typeof steamSession>;

export type SteamAccount = Pick<ConnectionData, "id" | "name" | "verified" | "friend_sync" | "visibility" | "two_way_link">;

export async function steamAccounts(session: Session): Promise<SteamAccount[]> {
  session.check();
  const list = await api<ConnectionData[]>("GET", connections, undefined, undefined, undefined, session.signal);
  session.check();
  return list.filter((a) => a.type === "steam" && !a.revoked && /^[\w-]+$/.test(a.id))
    .map(({ id, name, verified, friend_sync, visibility, two_way_link }) => ({ id, name, verified, friend_sync, visibility, two_way_link }));
}

async function currentAccount(session: Session, expected: SteamAccount) {
  const accounts = await steamAccounts(session);
  const account = accounts[0];
  if (accounts.length !== 1 || account.id !== expected.id || account.name !== expected.name || !account.verified) {
    throw new Error("Steam connection changed");
  }
  return account;
}

function authorizationURL(raw: string) {
  const target = safeURL(raw);
  const callbacks = target?.searchParams.getAll("openid.return_to");
  const callback = callbacks?.length === 1 ? safeURL(callbacks[0]) : null;
  const states = callback?.searchParams.getAll("state");
  if (isMock || !target || target.origin !== "https://steamcommunity.com" || target.username || target.password || target.hash ||
    target.pathname !== "/openid/login" || !callback || callback.origin !== "https://discord.com" || callback.username || callback.password || callback.hash ||
    !/^\/(?:api\/(?:v\d+\/)?)?connections\/steam(?:\/callback)?\/?$/.test(callback.pathname) || states?.length !== 1 || !states[0]) {
    throw new Error("Invalid Steam authorization destination");
  }
  return { url: target.href, state: states[0] };
}

async function waitForLink(session: Session, previous: SteamAccount[], reconnectId?: string) {
  const { signal, check } = session;
  const auth = await api<{ url: string }>("GET", "/connections/steam/authorize", undefined, undefined, undefined, signal);
  check();
  const { url, state } = authorizationURL(auth.url);
  await Browser.OpenURL(url);
  for (;;) {
    check();
    const result = await api<{ handoff_status: number }>("GET", "/connections/steam/callback/session-handoff", undefined, { state: [state] }, undefined, signal);
    check();
    if (result.handoff_status === 2) break;
    if (result.handoff_status !== 0) throw new Error("Steam authorization failed");
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, 1000);
      function cancel() { clearTimeout(timer); reject(signal.reason); }
      signal.addEventListener("abort", cancel, { once: true });
    });
  }
  const list = await steamAccounts(session);
  const changed = list.filter((a) => !previous.some((p) => p.id === a.id && p.name === a.name && p.verified === a.verified && p.two_way_link === a.two_way_link));
  const linked = changed.length === 1 ? changed[0] : !changed.length && list.find((a) => a.id === reconnectId);
  if (!linked || !linked.verified) throw new Error("Steam connection not confirmed");
  return list;
}

let linking = false;
export async function connectSteam(session: Session, previous: SteamAccount[], reconnectId?: string) {
  session.check();
  if (linking) throw new Error("Steam authorization already started");
  linking = true;
  const controller = new AbortController();
  const stop = () => controller.abort(session.signal.reason);
  const timer = setTimeout(() => controller.abort(new Error("Steam authorization timed out")), 300_000);
  session.signal.addEventListener("abort", stop, { once: true });
  try {
    const signal = controller.signal;
    return await Promise.race([
      waitForLink(steamSession(signal), previous, reconnectId),
      new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
    ]);
  } finally {
    clearTimeout(timer);
    session.signal.removeEventListener("abort", stop);
    linking = false;
  }
}

export async function prepareSteamSearch(session: Session, account: SteamAccount, consent: { sync: boolean; display: boolean }) {
  const current = await currentAccount(session, account);
  const sync = !current.friend_sync;
  const display = current.visibility !== 1 && consent.display;
  if (sync && !consent.sync) throw new Error("Friend sync not approved");
  if (!sync && !display) return current;
  const patch = { ...(sync && { friend_sync: true }), ...(display && { visibility: 1 }) };
  await requestInSession("PATCH", `${connections}/steam/${account.id}`, patch, undefined, undefined, session.signal, session.check);
  session.check();
  const updated = await currentAccount(session, account);
  if (!updated.friend_sync || (display && updated.visibility !== 1)) throw new Error("Steam settings not confirmed");
  if (display) emit("USER_PROFILE_UPDATE", { user: { id: session.currentUserId } });
  return updated;
}

interface SteamMatch {
  suggested_user_id: string;
  steam_name?: string;
  steam_display_name?: string;
  steam_avatar_url?: string;
  friend_since?: string;
}
interface Suggestion {
  suggested_user: User;
  reasons: { platform_type: string; name?: string }[];
}
export interface SteamSuggestion {
  user: User;
  primary?: string;
  secondary?: string;
  avatar?: string;
  since?: Date;
}
export interface SteamMatches { accountId: string; owner: string; matches: SteamMatch[] }
export type SteamResult = { status: "ok"; details: SteamMatches } | { status: "private" | "not_connected" };

export async function findSteamFriends(session: Session, account: SteamAccount): Promise<SteamResult> {
  session.check();
  if (!session.currentUserId || !account.friend_sync || !account.verified) throw new Error("Steam friend sync unavailable");
  const { body } = await requestInSession<{ status: string; steam_matches?: SteamMatch[] }>("POST", `${connections}/steam/friend-matches`,
    undefined, undefined, undefined, session.signal, session.check);
  session.check();
  if (body.status === "private" || body.status === "not_connected") return { status: body.status };
  if (body.status !== "ok") throw new Error("Steam friend search failed");
  return { status: "ok", details: { accountId: account.id, owner: session.currentUserId, matches: body.steam_matches ?? [] } };
}

function visible(value?: string) {
  if (typeof value === "string" && value.replaceAll(/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").trim()) return value.trim();
}

function friendDate(raw?: string) {
  if (!raw || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/.test(raw)) return;
  const date = new Date(raw);
  if (Number.isFinite(date.getTime()) && new Date(raw.slice(0, 10)).toISOString().startsWith(raw.slice(0, 10))) return date;
}

export async function savedSteamFriends(session: Session, account: SteamAccount, details?: SteamMatches): Promise<SteamSuggestion[]> {
  session.check();
  const list = await api<Suggestion[]>("GET", "/friend-suggestions", undefined, undefined, undefined, session.signal);
  session.check();
  const matches = details && details.owner === session.currentUserId && details.accountId === account.id
    ? new Map(details.matches.map((m) => [m.suggested_user_id, m])) : undefined;
  const suggestions = new Map<string, SteamSuggestion>();
  for (const { suggested_user: user, reasons } of list) {
    const reason = reasons?.find((r) => r.platform_type === "steam");
    if (!reason || !snowflake(user?.id) || user.id === session.currentUserId || !visible(user.username) || isIgnored(user.id)) continue;
    const match = matches?.get(user.id);
    const display = visible(match?.steam_display_name);
    const name = visible(match?.steam_name) ?? visible(reason.name);
    const image = discordMediaURL(match?.steam_avatar_url);
    suggestions.set(user.id, { user, primary: display ?? name, secondary: display ? name : undefined,
      avatar: image ? proxied(image) : undefined, since: display ? undefined : friendDate(match?.friend_since) });
  }
  return [...suggestions.values()];
}

export function steamRequestNote(account: SteamAccount) {
  const name = visible(account.name)?.replaceAll(/\s+/g, " ");
  if (!name || !account.verified) return;
  const note = t("WP1h68", { name });
  if (note.length <= 120) return note;
}

export async function requestSteamFriend(session: Session, id: string, share?: { account: SteamAccount; note: string }) {
  function beforeWrite() {
    session.check();
    const type = getRelationshipType(id);
    if (!snowflake(id) || id === session.currentUserId || isIgnored(id) || (type !== RelationshipType.NONE && type !== RelationshipType.SUGGESTION)) {
      throw new DOMException("The relationship changed", "AbortError");
    }
  }
  beforeWrite();
  if (share && steamRequestNote(await currentAccount(session, share.account)) !== share.note) throw new Error("Steam note changed");
  const body = { from_friend_suggestion: true, ...(share && { note: share.note }) };
  return requestInSession("PUT", `/users/@me/relationships/${id}`, body, undefined,
    { context: { location: "add_friend_steam_modal" } }, session.signal, () => { session.check(); beforeWrite(); });
}
