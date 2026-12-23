import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { api } from "./actions/messages";
import { previewInvite, type DiscoverableGuild, type Invite } from "./actions/guilds";
import { getCurrentUserId } from "./user";
import type { GameRecord } from "@/discord/games";

export interface GameCommunityGuild extends DiscoverableGuild {
  preferred_locale?: string | null;
}
interface GuildEntry {
  guild: GameCommunityGuild | null;
  status: "loading" | "ready" | "error";
  fetchedAt: number | null;
  error?: unknown;
}
interface InviteEntry {
  invite: Invite | null;
  status: "loading" | "ready" | "error";
  fetchedAt: number | null;
}
export interface GameCommunityPendingReturn {
  gameId: string;
  gameName: string;
  channelId: string;
  tab: "communities";
  source: "community_preview_return";
}
interface CommunityState extends Versioned {
  generation: number;
  guilds: Map<string, GuildEntry>;
  invites: Map<string, InviteEntry>;
  layout: "grid" | "list";
  localeGameId: string | null;
  excludedLocales: Set<string>;
  pendingReturn: GameCommunityPendingReturn | null;
}
export const useGameCommunityStore = defineStore<CommunityState>(() => ({
  v: 0, generation: 0, guilds: new Map(), invites: new Map(), layout: "grid",
  localeGameId: null, excludedLocales: new Set(), pendingReturn: null,
}));
let generation = 0;
const guildRequests = new Map<string, Promise<void>>();
const inviteRequests = new Map<string, Promise<void>>();

on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  generation++;
  guildRequests.clear();
  inviteRequests.clear();
  useGameCommunityStore.setState({ generation, guilds: new Map(), invites: new Map(), localeGameId: null, excludedLocales: new Set(), pendingReturn: null });
});

export function gameCommunityInviteCode(game: GameRecord): string | null {
  const website = game.websites?.find((website) => website.category === 18);
  return website?.url.slice(website.url.lastIndexOf("/") + 1) || null;
}
export function validGameCommunityInvite(invite: Invite | null | undefined, now = Date.now()): invite is Invite {
  return invite != null && !["RESOLVING", "EXPIRED", "BANNED"].includes(invite.state ?? "") &&
    (invite.expires_at == null || new Date(invite.expires_at).getTime() > now);
}
export function gameCommunityGuilds(ids: readonly string[]): GameCommunityGuild[] {
  const entries = useGameCommunityStore.getState().guilds;
  return ids.flatMap((id) => entries.get(id)?.guild ?? []);
}
export function gameCommunityLocales(guilds: readonly GameCommunityGuild[]): string[] {
  return [...new Set(guilds.map((guild) => guild.preferred_locale).filter((locale): locale is string => locale != null))];
}
export function filteredGameCommunityGuilds(gameId: string, guilds: readonly GameCommunityGuild[]): readonly GameCommunityGuild[] {
  const state = useGameCommunityStore.getState();
  if (state.localeGameId !== gameId || !state.excludedLocales.size) return guilds;
  return guilds.filter((guild) => guild.preferred_locale == null || !state.excludedLocales.has(guild.preferred_locale));
}
export function toggleGameCommunityLocale(gameId: string, locale: string, locales: readonly string[]): void {
  if (!locales.includes(locale)) return;
  const state = useGameCommunityStore.getState();
  const excludedLocales = new Set(state.localeGameId === gameId ? state.excludedLocales : []);
  if (excludedLocales.has(locale)) excludedLocales.delete(locale);
  else {
    if (locales.filter((value) => !excludedLocales.has(value)).length <= 1) return;
    excludedLocales.add(locale);
  }
  useGameCommunityStore.setState({ localeGameId: gameId, excludedLocales });
}

export async function fetchGameCommunityGuilds(ids: readonly string[]): Promise<void> {
  if (!getCurrentUserId() || !ids.length) return;
  const started = generation;
  const state = useGameCommunityStore.getState();
  const now = Date.now();
  const stale = [...new Set(ids)].filter((id) => {
    const entry = state.guilds.get(id);
    return !guildRequests.has(id) && (!entry || entry.status === "error" || entry.fetchedAt == null || now - entry.fetchedAt >= 3_600_000);
  });
  const pending = new Set(ids.flatMap((id) => guildRequests.get(id) ?? []));
  if (stale.length) {
    for (const id of stale) state.guilds.set(id, { guild: state.guilds.get(id)?.guild ?? null, status: "loading", fetchedAt: state.guilds.get(id)?.fetchedAt ?? null });
    touch(useGameCommunityStore);
    const request = (async () => {
      try {
        const response = await api<{ guilds: GameCommunityGuild[] }>("GET", "/discoverable-guilds", undefined, { guild_ids: stale });
        if (started !== generation) return;
        if (!Array.isArray(response.guilds)) throw new Error("Discord didn’t return community data.");
        const byId = new Map(response.guilds.map((guild) => [guild.id, guild]));
        for (const id of stale) state.guilds.set(id, { guild: byId.get(id) ?? null, status: "ready", fetchedAt: Date.now() });
      } catch (error) {
        if (started !== generation) return;
        for (const id of stale) state.guilds.set(id, { guild: state.guilds.get(id)?.guild ?? null, status: "error", fetchedAt: state.guilds.get(id)?.fetchedAt ?? null, error });
        throw error;
      } finally {
        if (started === generation) {
          for (const id of stale) guildRequests.delete(id);
          touch(useGameCommunityStore);
        }
      }
    })();
    for (const id of stale) guildRequests.set(id, request);
    pending.add(request);
  }
  await Promise.all(pending);
}

export async function fetchGameCommunityInvite(code: string): Promise<void> {
  if (!getCurrentUserId()) return;
  const running = inviteRequests.get(code);
  if (running) return running;
  const state = useGameCommunityStore.getState();
  const entry = state.invites.get(code);
  if (entry?.fetchedAt != null && Date.now() - entry.fetchedAt < 300_000) return;
  const started = generation;
  state.invites.set(code, { invite: entry?.invite ?? null, status: "loading", fetchedAt: entry?.fetchedAt ?? null });
  touch(useGameCommunityStore);
  const request = (async () => {
    try {
      const invite = await previewInvite(code);
      if (started !== generation) return;
      state.invites.set(code, { invite: validGameCommunityInvite(invite) ? invite : null, status: "ready", fetchedAt: Date.now() });
    } catch {
      if (started !== generation) return;
      state.invites.set(code, { invite: null, status: "error", fetchedAt: Date.now() });
    } finally {
      if (started === generation) { inviteRequests.delete(code); touch(useGameCommunityStore); }
    }
  })();
  inviteRequests.set(code, request);
  return request;
}

export function setGameCommunityPendingReturn(game: Pick<GameRecord, "id" | "name">, channelId: string, expectedGeneration: number): void {
  if (expectedGeneration !== generation || !getCurrentUserId()) return;
  useGameCommunityStore.setState({ pendingReturn: { gameId: game.id, gameName: game.name, channelId, tab: "communities", source: "community_preview_return" } });
}
export function clearGameCommunityPendingReturn(gameId: string): void {
  if (useGameCommunityStore.getState().pendingReturn?.gameId === gameId) useGameCommunityStore.setState({ pendingReturn: null });
}
