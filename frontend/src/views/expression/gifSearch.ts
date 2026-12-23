import { useEffect, useState } from "react";
import { useLocale } from "@/i18n";
import { fetchGifCategories, fetchTrendingGifs, searchGifs, suggestGifs, type GifResult } from "@/stores/actions/composer";
import { codedLinkSession } from "@/stores/codedLinks";
import { gifMediaURL, validGif } from "@/utils/gif";

function useRequest<T>(load: (term: string) => Promise<T>, term: string | null, delay = 0) {
  const locale = useLocale();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; term: string; locale: string; attempt: number; data?: T }>();
  useEffect(() => {
    if (term == null) return;
    const login = codedLinkSession();
    let live = true;
    const complete = (data?: T) => {
      if (live && !login.aborted) setResult({ load, term, locale, attempt, data });
    };
    const run = () => { if (!login.aborted) void load(term).then(complete, () => complete()); };
    const timer = window.setTimeout(run, delay);
    return () => { live = false; clearTimeout(timer); };
  }, [term, locale, load, attempt, delay]);
  const current = result?.load === load && result.term === term && result.locale === locale && result.attempt === attempt;
  return { data: current ? result.data : undefined, failed: current && !result.data, retry: () => setAttempt((n) => n + 1) };
}

function checkedResults(items: GifResult[]) {
  const result: GifResult[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!validGif(item?.url) || seen.has(item.url) || !gifMediaURL(item.src) ||
      !Number.isSafeInteger(item.width) || !Number.isSafeInteger(item.height) || item.width <= 0 || item.height <= 0) continue;
    seen.add(item.url);
    result.push(item);
  }
  return result;
}

const command = (term: string) => searchGifs(term, 20, "webp").then(checkedResults);
const search = (term: string) => searchGifs(term).then(checkedResults);
const trending = () => fetchTrendingGifs().then(checkedResults);

export function useGifSearch(term: string, mode: "command" | "picker" | "instant" | "trending") {
  const load = mode === "trending" ? trending : mode === "command" ? command : search;
  return useRequest(load, mode === "trending" || term ? term : null, mode === "command" ? 300 : mode === "picker" ? 250 : 0);
}

async function topics() {
  const { categories, gifs } = await fetchGifCategories();
  return {
    categories: categories.filter((entry) => typeof entry?.name === "string" && entry.name.trim() && gifMediaURL(entry.src)),
    preview: gifMediaURL(gifs[0]?.src),
  };
}

export function useGifTopics(enabled: boolean) {
  return useRequest(topics, enabled ? "" : null);
}

async function related(term: string) {
  const items = await suggestGifs(term);
  return [...new Set(items.filter((item) => typeof item === "string" && item.trim()))].slice(0, 5);
}

export function useGifSuggestions(term: string | null) {
  return useRequest(related, term).data;
}
