import { readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUser } from "@/stores/user";
import { frecencyValue, trackUse, type FrecencyEntry } from "@/utils/frecency";
import { gifMediaURL, validGif } from "@/utils/gif";
import type { Gif } from "./gifs";

const KEPT = 60, SHOWN = 6;

interface FrequentGifs {
  gifs: Record<string, Gif>;
  history: Record<string, FrecencyEntry>;
}

const key = (account: string) => `FrequentGIFStore:${account}`;

function load(account: string): FrequentGifs {
  const saved = readJSON<Partial<FrequentGifs> | null>(key(account), null);
  return { gifs: saved?.gifs ?? {}, history: saved?.history ?? {} };
}

function ranked({ history }: FrequentGifs, now: number) {
  return Object.keys(history).map((url) => ({ url, rank: frecencyValue(history[url], now) })).sort((a, b) => b.rank - a.rank);
}

export function recordGifUse(gif: Gif, now = Date.now()) {
  const account = getCurrentUser()?.id;
  if (!account || !validGif(gif.url)) return;
  const saved = load(account);
  const next: FrequentGifs = {
    gifs: { ...saved.gifs, [gif.url]: gif },
    history: trackUse(saved.history, gif.url, now),
  };
  for (const { url } of ranked(next, now).slice(KEPT)) {
    delete next.gifs[url];
    delete next.history[url];
  }
  writeJSON(key(account), next);
}

export function frequentGifs(now = Date.now()): Gif[] {
  const account = getCurrentUser()?.id;
  if (!account) return [];
  const saved = load(account);
  return ranked(saved, now).flatMap(({ url }) => {
    const gif = saved.gifs[url];
    return gif && validGif(gif.url) && gifMediaURL(gif.src) ? [gif] : [];
  }).slice(0, SHOWN);
}

export function forgetFrequentGifs(account: string) {
  globalThis.localStorage?.removeItem(key(account));
}

on<{ isSwitchingAccount?: boolean } | null>("LOGOUT", (payload) => {
  const account = getCurrentUser()?.id;
  if (account && !payload?.isSwitchingAccount) forgetFrequentGifs(account);
});
