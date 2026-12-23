import { useEffect, useRef, useState } from "react";
import type { GameAsset, GameRecord } from "@/discord/games";
import { eligibleGameId } from "@/discord/gameSuggestions";
import { api } from "@/stores/actions/messages";
import { cacheGameRecords, getCachedGame } from "@/stores/actions/statusGames";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { canAddBoardGame, type BoardGameType } from "./boardDraft";
import { boardGameAsset } from "./boardMedia";
import type { ProfileWidget } from "./contentTypes";

const catalog = [
  "363445589247131668", "700136079562375258", "1402418696126992445", "1402418491272986635", "1158877933042143272",
  "1402418703554842694", "1402418714716143646", "356875221078245376", "356875988589740042", "356877880938070016",
  "1402418487745581248", "1402418717781921935", "542075586886107149", "762434991303950386", "1402418436809953330",
  "356876590342340608", "1260340082150346932", "1253061774555611238", "1167674267748540516", "359509007423242240",
  "1257819671114289184", "1402418103702524046", "357607478105604096", "1137125502985961543", "1402418594532298837",
  "356875762940379136", "1121201675240210523", "1205090671527071784", "357607133254254632", "1402418075726254102",
  "363409643973771264", "359509387670192128", "1402418239342120960", "742897755160313986", "1215361187684946010",
  "1247227126416146462", "1402418440685486130", "1402418344912752671", "1402418571715543120", "1256912167685587034",
  "1402418078813523999", "356954277803065354", "1402418648332898466", "356879032584896512", "506950362461110273",
  "1113966530531704943", "356944273133928458", "363447565905166336", "363413743335374859", "356942674672091136",
  "426526722322726912", "1402418586244612216", "905961880789590076", "356888453796986880", "398632010442211348",
  "1402418082366095493", "1124351715618074634", "356888577310851072", "787443973538971748", "1197827812623650866",
  "1124349969906815007", "356875890958925834", "356889262362329098", "425778010222886912", "428055627030331402",
  "1224418065295478955", "1263691812338536570", "372438022647578634", "1129504162200166401", "1238113262969557002",
  "443159611479031808", "615752773690064908", "1182713227491147776", "358421669603311616", "1174041358995042375",
  "385538724592746496", "1124358970618953818", "428054228511227914", "1402417933225033759", "1234262945350025246",
  "363430548028522496", "359509332490059776", "358420454764969994", "1124353632758939688", "363413834301571072",
  "1162076274622222346", "359509759642042378", "477152881196269569", "449806905901056012", "1402418087793528862",
  "940810636273795162", "359510095811444736", "1245451463736692857", "356887282982191114", "1124351876033425529",
  "363411421553360896", "1162151882039504916", "1067554911358832721", "1140238527980916757", "359801269008859136",
  "1272842103910699040", "1276737795012165766",
];

export type PickerGame = GameRecord & { platform_availability?: string[] };
type PickerMode = BoardGameType | "profiles";
interface Match { id: string; icon?: GameAsset; platform_availability?: string[] }
interface Query { expires: number; results: Match[] }
interface Suggestions { suggested_games?: string[]; suggested_wishlist_games?: string[] }
interface Session {
  owner: string;
  generation: number;
  suggestions?: Promise<Suggestions>;
  queries: Map<string, Query>;
  games: Map<string, PickerGame | null>;
  pending: Map<string, Promise<void>>;
}
let session: Session | undefined;
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => { session = undefined; });

function isCurrent(owner: string, generation: number) {
  const state = useLurkingStore.getState();
  return state.connected && state.generation === generation && getCurrentUserId() === owner;
}

async function hydrate(cache: Session, ids: string[], profiles = false): Promise<PickerGame[]> {
  const missing: string[] = [];
  const pending = new Set<Promise<void>>();
  for (const id of ids) {
    if (cache.games.has(id)) continue;
    const request = cache.pending.get(id);
    if (request) pending.add(request);
    else {
      const existing = getCachedGame(id);
      if (existing) cache.games.set(id, existing);
      else missing.push(id);
    }
  }
  for (let i = 0; i < missing.length; i += 20) {
    const batch = missing.slice(i, i + 20);
    const request = api<PickerGame[]>("GET", "/games", undefined, { game_ids: batch }).then((games) => {
      for (const game of games) if (batch.includes(game.id) && game.name) cache.games.set(game.id, game);
      for (const id of batch) if (!cache.games.has(id)) cache.games.set(id, null);
    }).finally(() => { for (const id of batch) cache.pending.delete(id); });
    pending.add(request);
    for (const id of batch) cache.pending.set(id, request);
  }
  await Promise.all(pending);
  return ids.map((id) => getCachedGame(id) ?? cache.games.get(id)).filter((game): game is PickerGame => !!game && (profiles || canAddBoardGame(game)));
}

function shuffledCatalog() {
  const ids = [...catalog];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

async function suggested(cache: Session, type: BoardGameType, saved: ProfileWidget[], active: () => boolean, count: number) {
  cache.suggestions ??= api<Suggestions>("GET", "/users/@me/widgets/suggested-games").then((response) => {
    const fallback = shuffledCatalog();
    return {
      suggested_games: [...response.suggested_games ?? [], ...fallback],
      suggested_wishlist_games: [...response.suggested_wishlist_games ?? [], ...fallback],
    };
  }).catch((error) => { cache.suggestions = undefined; throw error; });
  const response = await cache.suggestions;
  const source = type === "want_to_play_games" ? response.suggested_wishlist_games : response.suggested_games;
  const excluded = new Set(saved.flatMap(({ data }) => "games" in data ? data.games.map((game) => game.game_id) : []));
  const stack = [...new Set(source)].filter((id) => snowflake(id) && !excluded.has(id));
  const start = type === "favorite_games" ? 6 : type === "played_games" ? 12 : 0;
  const ids = stack.slice(start, start + 6).concat(stack.slice(type === "want_to_play_games" ? 6 : 18));
  const results: PickerGame[] = [];
  for (let i = 0; i < ids.length && active() && results.length < 13 + count; i += 13) {
    const games = await hydrate(cache, ids.slice(i, i + 13));
    for (const game of games) if (boardGameAsset(game.id, game.media?.cover, 256)) results.push(game);
  }
  return results;
}

async function defaultMatches(cache: Session, query: string) {
  const now = Date.now();
  for (let length = query.length; length === query.length || length >= 7; length--) {
    const hit = cache.queries.get(query.slice(0, length));
    if (!hit || hit.expires <= now) continue;
    if (length === query.length || !hit.results.length) return hit.results;
    break;
  }
  const results = await api<Match[] | null>("GET", "/games/autocomplete", undefined, { q: [query], filter_group: ["default"] }) ?? [];
  cache.queries.delete(query);
  if (cache.queries.size >= 100) {
    const oldest = cache.queries.keys().next();
    if (!oldest.done) cache.queries.delete(oldest.value);
  }
  cache.queries.set(query, { results, expires: now + 3_600_000 });
  return results;
}

export function getBoardPickerGame(id: string) {
  if (session && isCurrent(session.owner, session.generation)) return session.games.get(id) ?? undefined;
}

export async function searchPickerGames(query: string, active: () => boolean, type?: PickerMode, saved?: ProfileWidget[], count = 0) {
  const owner = getCurrentUserId();
  const { generation, connected } = useLurkingStore.getState();
  if (!connected || !owner || !active()) return [];
  if (session?.owner !== owner || session.generation !== generation) {
    session = { owner, generation, games: new Map(), pending: new Map(), queries: new Map() };
  }
  const cache = session;
  const current = () => active() && isCurrent(owner, generation);
  const profiles = type === "profiles";
  if (type && !profiles && saved) return suggested(cache, type, saved, current, count);
  if (!query) return profiles ? [] : hydrate(cache, catalog);
  const matches = await defaultMatches(cache, query);
  if (!current()) return [];
  const byId = new Map<string, Match>();
  for (const match of matches) {
    if (eligibleGameId(match.id) && !byId.has(match.id)) byId.set(match.id, match);
    if (profiles && byId.size === 100) break;
  }
  const games = await hydrate(cache, [...byId.keys()], profiles);
  if (!current()) return [];
  const results = games.map((game) => {
    const match = byId.get(game.id);
    if (!match?.icon && !match?.platform_availability) return game;
    return {
      ...game,
      media: match.icon && boardGameAsset(game.id, match.icon, 32) ? { ...game.media, icon: match.icon } : game.media,
      platform_availability: match.platform_availability ?? game.platform_availability,
    };
  });
  cacheGameRecords(results.filter((game) => !getCachedGame(game.id)));
  return results;
}

const empty: PickerGame[] = [];
export function useGamePickerSearch(input: string | null, type?: PickerMode, saved?: ProfileWidget[], count = 0) {
  const owner = useCurrentUser()?.id;
  const generation = useLurkingStore((state) => state.connected ? state.generation : null);
  const query = input?.trim().toLowerCase().replaceAll("_", " ").slice(0, 100);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; games: PickerGame[]; failed?: boolean }>();
  const last = useRef(0);
  const key = `${owner}:${generation}:${type ?? ""}:${attempt}:${query ?? ""}`;
  useEffect(() => {
    if (!owner || generation == null || query == null) return;
    let cancelled = false;
    const active = () => !cancelled && isCurrent(owner, generation);
    const load = () => {
      if (!active()) return;
      last.current = query ? Date.now() : 0;
      searchPickerGames(query, active, type, saved, count).then((games) => {
        if (active()) setResult({ key, games });
      }, () => { if (active()) setResult({ key, games: empty, failed: true }); });
    };
    const delay = query ? Math.min(200, Math.max(0, last.current + 500 - Date.now())) : 0;
    const timer = window.setTimeout(load, delay);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, owner, generation, type, query, saved, count]);
  const current = result?.key === key && query != null ? result : undefined;
  return { games: current?.games ?? empty, loading: !current && query != null, failed: current?.failed, retry: () => retry((n) => n + 1) };
}
