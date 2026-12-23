import { useEffect, useRef, useState } from "react";
import type { Channel, Embed } from "@/discord/types";
import { parseMessage } from "@/markdown";
import { webEmbedTargets } from "@/markdown/ast";
import { can, getChannel, renderEmbeds, useCan, useUserSetting } from "@/stores";
import { requestInSession } from "@/stores/actions/messages";
import { canReadHistory } from "@/stores/channelAccess";
import { codedLinkSession } from "@/stores/codedLinks";
import { canPostExpression } from "@/stores/stickerAccess";
import { safeURL } from "@/utils/externalURL";
import { gifMediaURL } from "@/utils/gif";
import { Permissions } from "@/utils/permissions";
import { mediaWarning } from "@/views/chat/accessories/gallery";
import { previewEmbed } from "@/views/chat/constants";
import { currentEmojiPackScope, useEmojiPackScope } from "@/views/chat/emojiPackTarget";

function shareLink(raw: string) {
  const url = safeURL(raw);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
  if (/^(www\.|m\.)?youtube\.com$/.test(url.hostname) && url.pathname === "/watch") return /^\?v=[\w-]{11}$/.test(url.search);
  if (url.search) return false;
  switch (url.hostname.replace(/^www\./, "")) {
    case "tenor.com": return /^\/view\/[\w-]+-\d+\/?$/.test(url.pathname);
    case "klipy.com": case "giphy.com": return /^\/(gifs|clips|stickers)\/[\w-]+\/?$/.test(url.pathname);
    case "youtu.be": return /^\/[\w-]{11}\/?$/.test(url.pathname);
    case "youtube.com": return /^\/(shorts|embed)\/[\w-]{11}\/?$/.test(url.pathname);
    case "vimeo.com": return /^\/\d+\/?$/.test(url.pathname);
    case "twitch.tv": return /^\/videos\/\d+\/?$/.test(url.pathname);
    default: return !!gifMediaURL(raw) && !url.hostname.endsWith(".discordapp.net") && url.hostname !== "cdn.discordapp.com";
  }
}

export function mediaLinks(content: string) {
  const urls = new Set<string>();
  for (const raw of webEmbedTargets(parseMessage(content), true)) {
    if (shareLink(raw)) urls.add(raw);
    if (urls.size === 4) break;
  }
  return [...urls];
}

export function mediaPosters(urls: string[], embeds: Embed[]) {
  const sources = new Set<string>();
  for (const url of urls) {
    for (const embed of embeds) {
      if (embed?.url !== url || !previewEmbed(embed)) continue;
      const image = embed.thumbnail ?? embed.image;
      if (!image || mediaWarning(image, false) || (embed.video && mediaWarning(embed.video, false))) continue;
      const src = gifMediaURL(image.proxy_url ?? image.url);
      if (src) sources.add(src);
      if (sources.size === 4) return [...sources];
    }
  }
  return [...sources];
}

const empty: string[] = [];

export function usePostEmbeds(channel: Channel, content: string, slots: number) {
  const scope = useEmojiPackScope(channel.id, channel.guild_id);
  const render = useUserSetting(renderEmbeds);
  const embed = useCan(Permissions.EMBED_LINKS, channel);
  const enabled = !!(slots && scope && render && embed && content.includes("https://"));
  const cache = useRef(new Map<string, Embed[]>());
  const [images, setImages] = useState(empty);
  useEffect(() => {
    const entries = cache.current;
    return () => { entries.clear(); };
  }, [scope]);
  useEffect(() => {
    setImages(empty);
    if (!enabled || !scope) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, codedLinkSession()]);
    const current = () => {
      const live = getChannel(channel.id);
      return !signal.aborted && currentEmojiPackScope(scope) && renderEmbeds() && canPostExpression(live) &&
        canReadHistory(live) && can(Permissions.EMBED_LINKS | Permissions.ATTACH_FILES, live);
    };
    async function load() {
      if (!current()) return;
      const urls = mediaLinks(content);
      const entries = cache.current;
      for (const key of entries.keys()) if (!urls.includes(key)) entries.delete(key);
      const missing = urls.filter((url) => !entries.has(url));
      if (missing.length) {
        const result = await requestInSession<{ embeds?: Embed[] }>("POST", "/unfurler/embed-urls", { urls: missing }, undefined, undefined, signal, () => {
          if (!current()) throw new DOMException("Draft changed", "AbortError");
        });
        if (!current() || !Array.isArray(result.body?.embeds)) return;
        for (const url of missing) entries.set(url, result.body.embeds.filter((e) => e?.url === url));
      }
      if (entries.size) setImages(mediaPosters(urls, [...entries.values()].flat()));
    }
    const timer = setTimeout(() => { void load().catch(() => { if (current()) setImages(empty); }); }, 1000);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [enabled, scope, channel.id, content]);
  return enabled ? images.slice(0, slots) : empty;
}
