import { useLayoutEffect, useMemo } from "react";
import { subscribeLocale } from "@/i18n";
import { searchResolver } from "@/views/search/resolver";
import { tokenize } from "@/views/search/tokenizer";
import { privatePanelSession } from "./actions/privatePanelSession";
import { defineStore, touch } from "./core";
import { MAX_QUERY } from "./searchHistory";
import { canSmartSearch, watchSmartAccess, type SmartScope } from "./smartSearch";

type Size = 3 | 4;
interface Suggestion { id: string; text: string }
interface Entry { scope: SmartScope; options: Suggestion[]; index: number; loading: boolean }
interface Lookup { scope: SmartScope; bucket: "guilds" | "channels"; key: string; mounted: boolean }

const LIMIT = 20;
const empty: readonly string[] = [];
const useCache = defineStore(() => ({
  v: 0, generation: {}, guilds: new Map<string, Entry>(), channels: new Map<string, Entry>(), delay: 0, retryAt: 0,
}));
const state = useCache.getState;

function recheck(reset: boolean) {
  const { guilds, channels } = state();
  let dropped = reset;
  for (const cache of [guilds, channels]) {
    for (const [key, entry] of cache) {
      if (!reset && canSmartSearch(entry.scope)) continue;
      cache.delete(key);
      dropped = true;
    }
  }
  if (reset) useCache.setState({ generation: {}, delay: 0, retryAt: 0 });
  else if (dropped) useCache.setState({ generation: {} });
}
watchSmartAccess(recheck);
subscribeLocale(() => recheck(true));

function save({ bucket, key }: Lookup, entry: Entry) {
  const cache = state()[bucket];
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > 5) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  touch(useCache);
}

function windowOf({ options, index }: Entry, size: Size) {
  if (options.length < size) return options;
  return Array.from({ length: size }, (_, i) => options[(index + i) % options.length]);
}

function next(entry: Entry, size: Size): Entry {
  return { ...entry, index: (entry.index + size) % entry.options.length };
}

function appendQuestions(options: Suggestion[], rows: unknown[], guildId: string) {
  const resolver = searchResolver(guildId);
  const count = Math.min(rows.length, LIMIT);
  for (let i = 0; i < count; i++) {
    const row = rows[i] as { suggestion_id?: unknown; suggested_search_text?: unknown } | null;
    const id = row?.suggestion_id, raw = row?.suggested_search_text;
    if (typeof id !== "string" || !id || typeof raw !== "string" || raw.length > MAX_QUERY ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(raw)) continue;
    const text = raw.trim();
    if (!/[^\s\p{Default_Ignorable_Code_Point}]/u.test(text) || options.some((q) => q.id === id || q.text === text)) continue;
    if (text.includes(":") && tokenize(text, resolver).some((token) => token.type !== "NON_TOKEN")) continue;
    options.push({ id, text });
  }
}

async function load(lookup: Lookup, size: Size, previous?: Entry) {
  const { scope, bucket, key } = lookup;
  const pending: Entry = { scope, options: previous?.options ?? [], index: previous?.index ?? 0, loading: true };
  save(lookup, pending);
  const current = () => state()[bucket].get(key) === pending && canSmartSearch(scope);
  let rows: unknown[];
  try {
    const result = await privatePanelSession(current).request<{ suggestions?: unknown }>("POST",
      `/guilds/${scope.guildId}/intelligence/search/suggestions`, { channel_ids: scope.channelIds, limit: LIMIT });
    if (!Array.isArray(result?.suggestions)) throw new Error("Invalid search suggestions");
    rows = result.suggestions;
  } catch {
    if (!current()) return;
    if (previous && !lookup.mounted) return save(lookup, previous);
    const delay = Math.min(3_600_000, state().delay * 2 || 60_000);
    useCache.setState({ delay, retryAt: Date.now() + delay });
    if (previous) save(lookup, next(previous, size));
    else {
      state()[bucket].delete(key);
      touch(useCache);
    }
    return;
  }
  if (!current()) return;
  if (previous && !lookup.mounted) return save(lookup, previous);
  if (state().delay) useCache.setState({ delay: 0, retryAt: 0 });
  const options = previous ? windowOf(previous, size) : [];
  appendQuestions(options, rows, scope.guildId);
  save(lookup, previous && options.length === size ? next(previous, size) : { scope, options, index: 0, loading: false });
}

export interface SuggestedSearches {
  items: readonly string[];
  loading: boolean;
  advance: () => void;
}

export function useSuggestedSearches(scope: SmartScope | undefined, size: Size): SuggestedSearches {
  const lookup = useMemo<Lookup | undefined>(() => {
    if (!scope) return;
    const { guildId, channelIds } = scope;
    const key = channelIds.length ? `${guildId}:${[...new Set(channelIds)].sort().join(",")}` : guildId;
    return { scope: { guildId, channelIds }, bucket: channelIds.length ? "channels" : "guilds", key, mounted: false };
  }, [scope, size]);
  const generation = useCache((s) => lookup && s.generation);
  const entry = useCache((s) => lookup && s[lookup.bucket].get(lookup.key));
  useLayoutEffect(() => {
    if (!lookup || generation !== state().generation || !canSmartSearch(lookup.scope)) return;
    lookup.mounted = true;
    const cache = state()[lookup.bucket], existing = cache.get(lookup.key);
    if (existing) {
      cache.delete(lookup.key);
      cache.set(lookup.key, existing);
    } else if (Date.now() >= state().retryAt) void load(lookup, size);
    return () => { lookup.mounted = false; };
  }, [lookup, generation, size]);

  const items = useMemo(() => entry ? windowOf(entry, size).map((q) => q.text) : empty, [entry, size]);
  function advance() {
    if (!lookup?.mounted || !entry || entry.loading || !entry.options.length ||
      state()[lookup.bucket].get(lookup.key) !== entry || !canSmartSearch(lookup.scope)) return;
    if (entry.options.length >= size && entry.index + size >= entry.options.length && Date.now() >= state().retryAt) {
      void load(lookup, size, entry);
    } else save(lookup, next(entry, size));
  }
  return { items, loading: entry?.loading ?? false, advance };
}
