import { isAnimatedHash } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { privatePanelSession } from "./actions/privatePanelSession";
import { defineStore, type Versioned } from "./core";
import { useLurkingStore } from "./lurking";
import { useUserStore } from "./user";

export interface RecentAvatar {
  id: string;
  storageHash: string;
  description?: string | null;
}

interface History extends Versioned {
  avatars: readonly RecentAvatar[];
  status: "idle" | "loading" | "ready" | "error";
  expires: number;
  deleting?: RecentAvatar;
}

export const RECENT_AVATAR_LIMIT = 6;
const path = "/users/@me/avatars";
const initial = (): History => ({ v: 0, avatars: [], status: "idle", expires: 0 });
export const useRecentAvatars = defineStore(initial);
const state = useRecentAvatars.getState;
let pending: Promise<void> | undefined;
let issued = new WeakSet<RecentAvatar>();

function publish(update: Partial<History>) {
  useRecentAvatars.setState(({ v }) => ({ ...update, v: v + 1 }));
}

function reset() {
  pending = undefined;
  issued = new WeakSet();
  useRecentAvatars.setState({ ...initial(), v: state().v + 1 }, true);
}
useUserStore.subscribe((next, prev) => {
  if (next.authSession !== prev.authSession || next.currentUserId !== prev.currentUserId) reset();
});
useLurkingStore.subscribe((next, prev) => {
  if (next.generation !== prev.generation || next.sessionId !== prev.sessionId || next.connected !== prev.connected) reset();
});

function signedIn() {
  const { currentUserId, authSession } = useUserStore.getState();
  const { connected, sessionId } = useLurkingStore.getState();
  return !!currentUserId && !!authSession && connected && !!sessionId;
}

export function archivedAvatarURL(userId: string, avatar: RecentAvatar, size: number, animate: boolean): string {
  const ext = animate && isAnimatedHash(avatar.storageHash) ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${userId}/archived/${avatar.id}/${avatar.storageHash}.${ext}?size=${size}`;
}

function sameImage(a: RecentAvatar, b: RecentAvatar) {
  return a.id === b.id && a.storageHash === b.storageHash;
}

export function currentAvatar(avatar: RecentAvatar): boolean {
  const { avatars, deleting } = state();
  return signedIn() && issued.has(avatar) && deleting?.id !== avatar.id && avatars.some((row) => sameImage(row, avatar));
}

function parseHistory(body: unknown) {
  if (!body || typeof body !== "object" || !("avatars" in body) || !Array.isArray(body.avatars) || body.avatars.length > RECENT_AVATAR_LIMIT) {
    throw new Error("Invalid avatar history");
  }
  const avatars: RecentAvatar[] = [];
  for (const row of body.avatars) {
    if (!snowflake(row?.id) || avatars.some((entry) => entry.id === row.id) ||
        typeof row.storage_hash !== "string" || !/^(?:a_)?[a-zA-Z0-9-]+$/.test(row.storage_hash) ||
        row.description != null && typeof row.description !== "string") throw new Error("Invalid archived avatar");
    const avatar = Object.freeze({ id: row.id, storageHash: row.storage_hash, description: row.description });
    issued.add(avatar);
    avatars.push(avatar);
  }
  return Object.freeze(avatars);
}

export function invalidateRecentAvatars(): void {
  pending = undefined;
  publish({ status: "idle", expires: 0 });
}

export async function loadRecentAvatars(): Promise<void> {
  if (pending) return pending;
  if (!signedIn()) {
    publish({ status: "error" });
    return;
  }
  if (Date.now() < state().expires) return;
  const login = issued;
  const session = privatePanelSession(() => login === issued);
  const request: Promise<void> = session.request<unknown>("GET", path).then((body) => {
    if (pending !== request) return;
    const avatars = parseHistory(body);
    pending = undefined;
    publish({ avatars, status: "ready", expires: Date.now() + 5 * 60_000 });
  }).catch(() => {
    if (pending !== request) return;
    pending = undefined;
    publish({ status: "error" });
  });
  pending = request;
  publish({ status: "loading" });
  return request;
}

export async function deleteRecentAvatar(avatar: RecentAvatar): Promise<boolean> {
  if (state().deleting || !currentAvatar(avatar)) return false;
  const session = privatePanelSession(() => state().deleting === avatar);
  publish({ deleting: avatar });
  try {
    await session.request("DELETE", `${path}/${avatar.id}`, undefined, undefined, () => {
      if (!state().avatars.some((row) => sameImage(row, avatar))) throw new DOMException("Avatar changed", "AbortError");
    });
    session.assertCurrent();
    if (pending) invalidateRecentAvatars();
    publish({ avatars: state().avatars.filter((row) => !sameImage(row, avatar)) });
    return true;
  } catch {
    return false;
  } finally {
    if (state().deleting === avatar) publish({ deleting: undefined });
  }
}
