import { assetURL } from "@/utils/cdn";
import assetsRaw from "./emoji/assets.json?raw";

let assets: Record<string, string> | undefined;
const NO_IMAGE = new Set(["\u2122", "\u2122\ufe0f", "\xa9", "\xa9\ufe0f", "\xae", "\xae\ufe0f"]);
const urlCache = new Map<string, string>();

function toCodePoint(surrogate: string): string {
  const s = surrogate.includes("\u200d") ? surrogate : surrogate.replaceAll("\ufe0f", "");
  return [...s].map((c) => c.codePointAt(0)?.toString(16)).join("-");
}

export function emojiImageURL(surrogate: string): string {
  let url = urlCache.get(surrogate);
  if (url != null) return url;
  assets ??= JSON.parse(assetsRaw) as Record<string, string>;
  const hash = NO_IMAGE.has(surrogate) ? undefined : assets[toCodePoint(surrogate)];
  url = hash != null ? assetURL(`${hash}.svg`) : "";
  urlCache.set(surrogate, url);
  return url;
}
