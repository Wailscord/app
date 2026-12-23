import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { favoriteGifKey, removeGif, toggleGif, type Gif, type GifFavorites, type SavedGifCategory } from "./gifs";

export const gifCategoryExperiment = "2026-10-favorite-gif-categories";
const experimentHash = murmurhash3(gifCategoryExperiment);
export const maxGifCategories = 100;
export const maxGifCategoryNameLength = 100;
const maxMemberships = 100;
const maxFavoriteGifBytes = 762880;

export function useGifCategoriesEnabled(): boolean {
  return useExperimentBucket(gifCategoryExperiment) === 1;
}

export function gifCategoriesEnabled(): boolean {
  return getUserExperimentBucket(experimentHash) === 1;
}

export function sortedGifCategories(fav: GifFavorites): SavedGifCategory[] {
  return fav.categories?.toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0)) ?? [];
}

export type FavoriteGifEdit =
  | { kind: "add"; gif: Gif; categoryId?: string }
  | { kind: "remove"; url: string }
  | { kind: "create"; name: string; gif?: Gif; url?: string }
  | { kind: "rename"; id: string; name: string }
  | { kind: "delete"; id: string }
  | { kind: "order"; ids: string[] }
  | { kind: "membership"; url: string; id: string; checked: boolean };

const utf8 = new TextEncoder();
function varintBytes(value: number) {
  return Math.max(1, Math.ceil((32 - Math.clz32(value)) / 7));
}

function numberBytes(value = 0) {
  return value === 0 ? 0 : 1 + varintBytes(value);
}

function delimitedBytes(length: number) {
  return 1 + varintBytes(length) + length;
}

function stringBytes(value: string) {
  return delimitedBytes(/[^\x00-\x7f]/.test(value) ? utf8.encode(value).length : value.length);
}

function exceedsLimit(fav: GifFavorites, hideTooltip = false): boolean {
  let bytes = hideTooltip ? 2 : 0;
  for (const category of fav.categories ?? []) {
    const id = category.id ? stringBytes(category.id) : 0;
    const name = category.name ? stringBytes(category.name) : 0;
    bytes += delimitedBytes(id + name + numberBytes(category.order));
  }
  const gifs = fav.gifs ?? {};
  for (const url in gifs) {
    if (!Object.hasOwn(gifs, url)) continue;
    const gif = gifs[url];
    let size = gif.format && gif.format !== "NONE" ? 2 : 0;
    if (gif.src) size += stringBytes(gif.src);
    size += numberBytes(gif.width) + numberBytes(gif.height) + numberBytes(gif.order);
    for (const id of gif.categoryIds ?? []) size += stringBytes(id);
    bytes += delimitedBytes(stringBytes(url) + delimitedBytes(size));
    if (bytes > maxFavoriteGifBytes) return true;
  }
  return false;
}

function membership(fav: GifFavorites, key: string, id: string, checked: boolean): GifFavorites | null {
  if (!fav.gifs || !Object.hasOwn(fav.gifs, key) || !fav.categories?.some((category) => category.id === id)) return null;
  const gif = fav.gifs[key];
  const ids = gif.categoryIds ?? [];
  if (ids.includes(id) === checked || (checked && ids.length >= maxMemberships)) return null;
  const categoryIds = checked ? [...ids, id] : ids.filter((entry) => entry !== id);
  return { ...fav, gifs: { ...fav.gifs, [key]: { ...gif, categoryIds } } };
}

function add(fav: GifFavorites, gif: Gif, id?: string): GifFavorites | "full" | null {
  const key = favoriteGifKey(gif.url, fav);
  if (fav.gifs && Object.hasOwn(fav.gifs, key)) return id == null ? null : membership(fav, key, id, true);
  if (id != null && !fav.categories?.some((category) => category.id === id)) return null;
  const next = toggleGif(fav, gif, id);
  if (next === fav) return null;
  return exceedsLimit(next, fav.hideTooltip) ? "full" : next;
}

export function applyFavoriteGifEdit(fav: GifFavorites, edit: FavoriteGifEdit): GifFavorites | "full" | null {
  const categories = fav.categories ?? [];
  switch (edit.kind) {
    case "add": return add(fav, edit.gif, edit.categoryId);
    case "remove": {
      const key = favoriteGifKey(edit.url, fav);
      if (!fav.gifs || !Object.hasOwn(fav.gifs, key)) return null;
      return removeGif(fav, key);
    }
    case "membership": return membership(fav, favoriteGifKey(edit.url, fav), edit.id, edit.checked);
    case "create": {
      const name = edit.name.trim().slice(0, maxGifCategoryNameLength);
      if (!name || categories.length >= maxGifCategories) return null;
      const id = crypto.randomUUID();
      const order = categories.reduce((max, category) => Math.max(max, category.order ?? 0), -1) + 1;
      const next = { ...fav, categories: [...categories, { id, name, order }] };
      if (edit.gif) return add(next, edit.gif, id);
      if (edit.url != null) return membership(next, favoriteGifKey(edit.url, next), id, true);
      return next;
    }
    case "rename": {
      const name = edit.name.trim().slice(0, maxGifCategoryNameLength);
      const index = categories.findIndex((category) => category.id === edit.id);
      if (index < 0 || !name || categories[index].name === name) return null;
      return { ...fav, categories: categories.with(index, { ...categories[index], name }) };
    }
    case "delete": {
      if (!categories.some((category) => category.id === edit.id)) return null;
      const next = { ...fav, categories: categories.filter((category) => category.id !== edit.id) };
      if (!fav.gifs) return next;
      let gifs: GifFavorites["gifs"];
      for (const url in fav.gifs) {
        const gif = fav.gifs[url];
        if (!gif.categoryIds?.includes(edit.id)) continue;
        gifs ??= { ...fav.gifs };
        gifs[url] = { ...gif, categoryIds: gif.categoryIds.filter((id) => id !== edit.id) };
      }
      if (gifs) next.gifs = gifs;
      return next;
    }
    case "order": {
      const orders = new Map(edit.ids.map((id, index) => [id, index]));
      let next = categories;
      for (const [index, category] of categories.entries()) {
        const order = orders.get(category.id);
        if (order == null || order === (category.order ?? 0)) continue;
        if (next === categories) next = categories.slice();
        next[index] = { ...category, order };
      }
      return next === categories ? null : { ...fav, categories: next };
    }
  }
}
