import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

export const MAX_QUERY = 512;
const LIMIT = 5;
const storageKey = (account: string) => `SearchStore:${account}`;

export const useSearchHistoryStore = defineStore(() => ({ v: 0, history: new Map<string, string[]>() }));

on<ReadyPayload>("READY", ({ user }) => {
  const saved = readJSON<Record<string, unknown> | null>(storageKey(user.id), null);
  const history = new Map<string, string[]>();
  for (const [id, values] of Object.entries(saved ?? {})) {
    if (!Array.isArray(values)) continue;
    const queries = values.filter((q) => typeof q === "string" && q.trim() && q.length <= MAX_QUERY);
    if (queries.length) history.set(id, queries.slice(0, LIMIT));
  }
  useSearchHistoryStore.setState({ history });
});

on("LOGOUT", () => {
  const account = getCurrentUserId();
  if (account && useSearchHistoryStore.getState().history.size) globalThis.localStorage?.removeItem(storageKey(account));
});

function save(account: string, history: Map<string, string[]>) {
  if (history.size) writeJSON(storageKey(account), Object.fromEntries(history));
  else globalThis.localStorage?.removeItem(storageKey(account));
  touch(useSearchHistoryStore);
}

export function rememberSearch(id: string, query: string) {
  const account = getCurrentUserId();
  query = query.trim();
  if (!account || !query || query.length > MAX_QUERY) return;
  const { history } = useSearchHistoryStore.getState();
  const queries = history.get(id) ?? [];
  const index = queries.indexOf(query);
  if (index === 0) return;
  if (index !== -1) queries.splice(index, 1);
  else if (queries.length && query.startsWith(queries[0])) queries.shift();
  queries.unshift(query);
  if (queries.length > LIMIT) queries.pop();
  history.set(id, queries);
  save(account, history);
}

export function clearSearchHistory(id: string) {
  const account = getCurrentUserId();
  const { history } = useSearchHistoryStore.getState();
  if (account && history.delete(id)) save(account, history);
}
