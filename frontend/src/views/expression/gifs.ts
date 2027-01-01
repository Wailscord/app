import type { GifResult } from "@/stores/actions/composer";
import { safeURL } from "@/utils/externalURL";
import { gifMediaURL, validGif } from "@/utils/gif";

interface SavedGif {
  src: string;
  width: number;
  height: number;
  format?: "IMAGE" | "VIDEO" | "NONE" | 0 | 1 | 2;
  order?: number;
  categoryIds?: string[];
}

export type SavedGifCategory = { id: string; name: string; order: number };

export type GifFavorites = {
  gifs?: Record<string, SavedGif>;
  hideTooltip?: boolean;
  categories?: SavedGifCategory[];
};

export type Gif = Pick<GifResult, "url" | "src" | "width" | "height"> & Partial<Pick<GifResult, "id" | "gif_src">> & Pick<SavedGif, "format">;

export function videoSource(src: string): boolean {
  return /\.(mp4|webm)(\?|$)/i.test(src);
}

function attachment(url: URL): boolean {
  if (!url.pathname.startsWith("/attachments/") && !url.pathname.startsWith("/ephemeral-attachments/")) return false;
  const host = url.hostname;
  return host === "cdn.discordapp.com" || host.endsWith(".cdn.discordapp.com") ||
    host === "media.discordapp.net" || host.endsWith(".media.discordapp.net") ||
    /^(?:cdn-[^.]+\.discordapp\.com|media-[^.]+\.discordapp\.net)$/.test(host);
}

export function favoriteGifKey(url: string, favorites?: GifFavorites): string {
  if (!url.includes("?") || (favorites?.gifs && Object.hasOwn(favorites.gifs, url))) return url;
  const parsed = safeURL(url);
  if (!parsed || parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password || !attachment(parsed)) return url;
  for (const key of ["ex", "is", "hm"]) {
    if (parsed.searchParams.has(key)) parsed.searchParams.delete(key);
  }
  return parsed.href;
}

function dimensions(gif: SavedGif): boolean {
  return Number.isInteger(gif.width) && gif.width > 0 && gif.width <= 0xffffffff &&
    Number.isInteger(gif.height) && gif.height > 0 && gif.height <= 0xffffffff;
}

function favoriteMedia(gif: Gif): string | undefined {
  const src = gifMediaURL(gif.src);
  if (!src) return;
  const url = new URL(src);
  const proxy = attachment(url) || (/^images-ext-\d+\.discordapp\.net$/.test(url.hostname) && url.pathname.startsWith("/external/"));
  const chosen = gif.gif_src && (proxy || videoSource(src)) ? gifMediaURL(gif.gif_src) : src;
  if (!chosen || !proxy || !/\.(webp|avif|gif)(\?|$)/i.test(chosen)) return chosen;
  const animated = new URL(chosen);
  if (/\.(avif|gif)$/i.test(animated.pathname)) animated.searchParams.set("format", "webp");
  animated.searchParams.set("animated", "true");
  return animated.href;
}

export function removeGif(favorites: GifFavorites, key: string): GifFavorites {
  const gifs = { ...favorites.gifs };
  delete gifs[key];
  return { ...favorites, gifs };
}

export function toggleGif(favorites: GifFavorites, gif: Gif, categoryId?: string): GifFavorites {
  if (!validGif(gif.url) || !dimensions(gif)) return favorites;
  const previous = favorites.gifs ?? {};
  const key = favoriteGifKey(gif.url, favorites);
  if (Object.hasOwn(previous, key)) return removeGif(favorites, key);
  const src = favoriteMedia(gif);
  if (!src) return favorites;
  let order = 0;
  let count = 0;
  for (const url in previous) {
    if (!Object.hasOwn(previous, url)) continue;
    count++;
    order = Math.max(order, previous[url].order ?? 0);
  }
  const format = /\.(webp|avif|gif)(\?|$)/i.test(src) ? "IMAGE" : gif.format ?? (videoSource(src) ? "VIDEO" : "IMAGE");
  const saved: SavedGif = { src, width: gif.width, height: gif.height, format, order: order + 1 };
  if (categoryId != null) saved.categoryIds = [categoryId];
  return { ...favorites, gifs: { ...previous, [key]: saved }, hideTooltip: favorites.hideTooltip || count >= 2 };
}

export function savedGifs(favorites: GifFavorites, query: string): Gif[] {
  const needle = query.toLowerCase().replaceAll(/[-_ ]/g, "");
  const result: (Gif & { order?: number })[] = [];
  const gifs = favorites.gifs ?? {};
  for (const url in gifs) {
    if (!Object.hasOwn(gifs, url) || (needle && !url.toLowerCase().replaceAll(/[-_]/g, "").includes(needle))) continue;
    const gif = gifs[url];
    if (!gif || !dimensions(gif) || !validGif(url)) continue;
    const src = gifMediaURL(gif.src);
    if (!src) continue;
    const format = gif.format === 2 ? "VIDEO" : gif.format === 1 ? "IMAGE" : gif.format;
    result.push({ ...gif, url, src, format });
  }
  return result.sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
}

const GAP = 12;
const INSET = 32;

export function gifColumns(width: number, max: number) {
  return Math.max(1, Math.min(max, Math.floor((width + INSET) / 200)));
}

export function masonry(gifs: Gif[], width: number) {
  const columns = gifColumns(width, 8);
  const columnWidth = (width - GAP * (columns - 1)) / columns;
  const heights = new Array<number>(columns).fill(0);
  const tiles = gifs.map((gif) => {
    const column = heights.indexOf(Math.min(...heights));
    const height = gif.width > 0 && gif.height > 0 ? Math.round((columnWidth * gif.height) / gif.width) : columnWidth;
    const top = heights[column];
    heights[column] += height + GAP;
    return { gif, style: { top, insetInlineStart: column * (columnWidth + GAP), width: columnWidth, height } };
  });
  return { tiles, height: Math.max(0, Math.max(...heights) - GAP) };
}
