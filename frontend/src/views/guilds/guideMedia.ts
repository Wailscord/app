import { emojiImageURL } from "@/markdown/emojiImage";
import { proxied } from "@/platform/native";
import type { GuideResource } from "@/stores/actions/serverOnboardingGuide";
import { guideHash } from "@/stores/actions/serverOnboardingGuidePolicy";
import { cdnSize, emojiURL, isAnimatedHash } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";

export function guideAsset(path: "home-headers" | "new-member-actions" | "resource-channels", id: string, hash: string, size: number) {
  if (!snowflake(id) || !guideHash(hash)) return;
  const ext = isAnimatedHash(hash) ? "gif" : "png";
  return proxied(`https://cdn.discordapp.com/${path}/${id}/${hash}.${ext}?size=${cdnSize(size * (globalThis.devicePixelRatio ?? 1))}`);
}

export function guideThumbnail(row: Pick<GuideResource, "channel_id" | "icon" | "emoji">, task: boolean) {
  if (row.emoji?.name) {
    if (!row.emoji.id) return emojiImageURL(row.emoji.name);
    if (snowflake(row.emoji.id)) return emojiURL(row.emoji.id, !!row.emoji.animated, 48);
  }
  if (row.icon) return guideAsset(task ? "new-member-actions" : "resource-channels", row.channel_id, row.icon, 128);
}
