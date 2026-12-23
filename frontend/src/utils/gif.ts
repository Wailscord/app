import { safeURL } from "./externalURL";

export function validGif(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 2000 || !/^https:\/\/[^/\\?#\s][^\s<>\\]*$/i.test(raw)) return false;
  const url = safeURL(raw);
  return !!url && !url.username && !url.password;
}

const providers = new Set(["media.tenor.com", "media.tenor.co", "c.tenor.com", "static.klipy.com", "media.giphy.com", "i.giphy.com"]);

export function gifMediaURL(raw: unknown): string | undefined {
  if (typeof raw !== "string" || /[\s<>\\]/.test(raw)) return;
  const url = safeURL(raw.startsWith("//") ? `https:${raw}` : raw);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) return;
  if (url.hostname === "cdn.discordapp.com" || url.hostname === "media.discordapp.net" || /^images-ext-\d+\.discordapp\.net$/.test(url.hostname)) return url.href;
  if (providers.has(url.hostname) && /\.(?:gif|webp|avif|png|jpe?g|mp4|webm)$/i.test(url.pathname)) return url.href;
}
