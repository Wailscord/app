import { useMemo } from "react";
import type { GifItem, GifSource } from "@/extensions/api";
import { applyHooks, useHookRevision } from "@/extensions/hooks";
import { t } from "@/i18n";
import { fetchGifCategories, fetchTrendingGifs, searchGifs, selectGif, suggestGifs } from "@/stores/actions/composer";
import { gifMediaURL, validGif } from "@/utils/gif";

const standard: GifSource = {
  name: "Klipy",
  search: (query, { limit, format }) => searchGifs(query, limit, format),
  trending: (limit) => fetchTrendingGifs(limit),
  categories: async () => {
    const { categories, gifs } = await fetchGifCategories();
    return { categories, preview: gifs[0]?.src };
  },
  suggest: suggestGifs,
  select: selectGif,
};

function checkedResults(items: GifItem[]) {
  const result: GifItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!validGif(item?.url) || seen.has(item.url) || !gifMediaURL(item.src) ||
      !Number.isSafeInteger(item.width) || !Number.isSafeInteger(item.height) || item.width <= 0 || item.height <= 0) continue;
    seen.add(item.url);
    result.push(item);
  }
  return result;
}

interface GifLoaders {
  command(term: string): Promise<GifItem[]>;
  search(term: string): Promise<GifItem[]>;
  trending(): Promise<GifItem[]>;
  topics(): Promise<{ categories: { name: string; src: string }[]; preview?: string }>;
  related(term: string): Promise<string[]>;
}

function createLoaders(source: GifSource): GifLoaders {
  return {
    command: async (term: string) => checkedResults(await source.search(term, { limit: 20, format: "webp" })),
    search: async (term: string) => checkedResults(await source.search(term, { limit: 50, format: "webm" })),
    trending: async () => checkedResults(await source.trending(50)),
    topics: async () => {
      const { categories, preview } = await source.categories();
      return {
        categories: categories.filter((entry) => typeof entry?.name === "string" && entry.name.trim() && gifMediaURL(entry.src)),
        preview: gifMediaURL(preview),
      };
    },
    related: async (term: string) => {
      const items = await source.suggest(term);
      return [...new Set(items.filter((item) => typeof item === "string" && item.trim()))].slice(0, 5);
    },
  };
}

const loaders = new WeakMap<GifSource, GifLoaders>();
const currentSource = () => applyHooks("gif.source", standard);

function useGifSource(): GifSource {
  const revision = useHookRevision();
  return useMemo(currentSource, [revision]);
}

export function useGifLoaders(): GifLoaders {
  const source = useGifSource();
  const known = loaders.get(source) ?? createLoaders(source);
  loaders.set(source, known);
  return known;
}

export function useGifSearchLabel(): string {
  const { name } = useGifSource();
  return t("T1Frnm").replace(standard.name, () => name);
}

export async function reportGifSelection(id: string, query: string): Promise<void> {
  await currentSource().select(id, query);
}
