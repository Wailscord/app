import { useEffect } from "react";
import { gameIsRestricted, type GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { defineStore, touch, type Versioned } from "../core";
import { on } from "../dispatcher";
import { getCurrentUser, getCurrentUserId, useUserStore } from "../user";
import { api } from "./messages";

const GAME_TOKEN = /<@\$(\d+)>/g;
const BATCH_SIZE = 20;
const RETRY_MS = 15_000;

interface GameEntry {
  game?: GameRecord;
  mature?: boolean;
  retryAt?: number;
}

interface GameState extends Versioned {
  games: Map<string, GameEntry>;
  queued: string[];
}

const useGames = defineStore<GameState>(() => ({ v: 0, games: new Map(), queued: [] }));
export const subscribeCachedGames = useGames.subscribe;
on(["READY", "LOGOUT"], () => useGames.setState({ games: new Map(), queued: [] }));

async function fetchGames(games: GameState["games"], ids: string[]) {
  let result: GameRecord[];
  try {
    result = await api<GameRecord[]>("GET", "/games", undefined, { game_ids: ids });
  } catch {
    if (useGames.getState().games !== games) return;
    const failed = { retryAt: Date.now() + RETRY_MS };
    for (const id of ids) games.set(id, failed);
    return;
  }
  if (useGames.getState().games !== games) return;
  cacheGameRecords(result);
}

export function cacheGameRecords(records: readonly GameRecord[]) {
  if (!records.length) return;
  const { games } = useGames.getState();
  for (const game of records) games.set(game.id, { game, mature: gameIsRestricted(game, false) });
  touch(useGames);
}

const unavailable: GameEntry = {};

function queueGame({ games, queued }: GameState, id: string) {
  const entry = games.get(id);
  if (entry && (entry.retryAt == null || entry.retryAt > Date.now())) return;
  games.set(id, unavailable);
  if (!queued.length) queueMicrotask(() => {
    if (useGames.getState().games !== games) return;
    for (let i = 0; i < queued.length; i += BATCH_SIZE) void fetchGames(games, queued.slice(i, i + BATCH_SIZE));
    queued.length = 0;
  });
  queued.push(id);
}

export function useCachedGameVersion() {
  return useGames((state) => state.v);
}

export function getCachedGame(id: string) {
  return useGames.getState().games.get(id)?.game;
}

export function* cachedGameRecords() {
  for (const { game } of useGames.getState().games.values()) if (game) yield game;
}

export function useGameRecords(ids: readonly string[]) {
  const games = useGames((s) => s.games);
  useEffect(() => {
    const state = useGames.getState();
    if (state.games === games && getCurrentUserId()) for (const id of ids) queueGame(state, id);
  }, [games, ids]);
  useCachedGameVersion();
  return games;
}

export function useGameRecord(id: string | undefined) {
  const games = useGames((s) => s.games);
  useEffect(() => {
    const state = useGames.getState();
    if (id && state.games === games && getCurrentUserId()) queueGame(state, id);
  }, [games, id]);
  return useGames((s) => id ? s.games.get(id)?.game : undefined);
}

export function requestStatusGames(text: string): void {
  if (!text.includes("<@$") || !getCurrentUserId()) return;
  const state = useGames.getState();
  for (const [, id] of text.matchAll(GAME_TOKEN)) queueGame(state, id);
}

export function statusGameText(text: string): string {
  if (!text.includes("<@$")) return text;
  const { games } = useGames.getState();
  const restricted = getCurrentUser()?.nsfw_allowed === false;
  return text.replace(GAME_TOKEN, (_, id: string) => {
    const entry = games.get(id);
    return entry?.game != null && !(restricted && entry.mature) ? entry.game.name : t("11pdXZ");
  });
}

export function useStatusGames(text: string): string {
  const games = useGames((s) => s.games);
  useEffect(() => {
    if (useGames.getState().games === games) requestStatusGames(text);
  }, [text, games]);
  const select = () => statusGameText(text);
  useUserStore(select);
  return useGames(select);
}
