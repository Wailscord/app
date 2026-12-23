import { hasNitroPerk } from "@/discord/nitroPerk";
import type { User } from "@/discord/types";
import { presets } from "@/discord/videoBackground";
import { proxied } from "@/platform/native";
import { cdnSize } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";

export interface Asset {
  type: 0;
  user_id: string;
  id: string;
  asset: string;
  last_used?: string | null;
}

export type Background = "blur" | number | Asset | null;
export const maxAssets = 25;

export function customAsset(input: unknown, account: string): input is Asset {
  const item = input as Partial<Asset> | null;
  return item?.type === 0 && item.user_id === account && snowflake(account) && snowflake(item.id) &&
    typeof item.asset === "string" && /^(?:[av]_)?[0-9a-f]{32}$/.test(item.asset);
}

export function sortedAssets(data: unknown, account: string) {
  const assets = new Map<string, Asset>();
  if (Array.isArray(data)) {
    for (const item of data) if (customAsset(item, account)) assets.set(item.id, item);
  }
  return [...assets.values()].sort((a, b) => {
    const date = a.last_used && b.last_used && Date.parse(b.last_used) - Date.parse(a.last_used);
    return date || b.id.length - a.id.length || b.id.localeCompare(a.id);
  }).slice(0, maxAssets);
}

export function sameChoice(a: Background, b: Background) {
  return a === b || !!a && typeof a === "object" && !!b && typeof b === "object" &&
    a.id === b.id && a.user_id === b.user_id && a.asset === b.asset;
}

export function permitted(choice: Background, user: User | undefined) {
  if (choice == null || choice === "blur") return true;
  if (typeof choice === "number") return presets.some(p => p.id === choice);
  return !!user && customAsset(choice, user.id) && hasNitroPerk(user, 12);
}

export function readBackground(section: unknown, account: string): Background {
  const voice = section as { presetOption?: number; blur?: { useBlur?: boolean }; customAsset?: { id: string; assetHash: string } } | undefined;
  const asset = voice?.customAsset;
  if (asset) return { type: 0, id: asset.id, user_id: account, asset: asset.assetHash };
  if (voice?.presetOption != null) return voice.presetOption;
  return voice?.blur?.useBlur === true ? "blur" : null;
}

export function backgroundPatch(choice: Background) {
  return { voiceAndVideo: {
    blur: choice === "blur" ? { useBlur: true } : null,
    presetOption: typeof choice === "number" ? choice : null,
    customAsset: choice && typeof choice === "object" ? { id: choice.id, assetHash: choice.asset } : null,
  } };
}

export function mediaFor(choice: number | Asset, size: number, animate = true) {
  let path: string, video = false, gif = false;
  if (typeof choice === "number") {
    const preset = presets.find(p => p.id === choice);
    if (!preset) throw new Error("Unknown camera preset");
    video = preset.file.endsWith(".mp4");
    path = "assets/content/" + preset.file;
  } else {
    if (!customAsset(choice, choice.user_id)) throw new Error("Invalid camera asset");
    video = choice.asset.startsWith("v_");
    gif = animate && choice.asset.startsWith("a_");
    const ext = video ? "mp4" : gif ? "gif" : "png";
    path = `video-filter-assets/${choice.user_id}/${choice.id}/${choice.asset}.${ext}`;
    if (!video) path += "?size=" + cdnSize(size * (globalThis.devicePixelRatio || 1));
  }
  const src = proxied("https://cdn.discordapp.com/" + path);
  if (!src) throw new Error("Camera asset unavailable");
  return { src, video, gif };
}
