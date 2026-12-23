export interface SocialPlatform { host: string; name: string; url: string }

export const platforms: SocialPlatform[] = [
  { host: "facebook", name: "Facebook", url: "https://facebook.com/" },
  { host: "instagram", name: "Instagram", url: "https://instagram.com/" },
  { host: "twitter", name: "Twitter", url: "https://twitter.com/" },
  { host: "tiktok", name: "TikTok", url: "https://tiktok.com/" },
  { host: "twitch", name: "Twitch", url: "https://twitch.tv/" },
  { host: "patreon", name: "Patreon", url: "https://patreon.com/" },
  { host: "reddit", name: "Reddit", url: "https://reddit.com/r/" },
  { host: "youtube", name: "YouTube", url: "https://youtube.com/" },
  { host: "steamcommunity", name: "Steam", url: "https://steamcommunity.com/" },
  { host: "soundcloud", name: "SoundCloud", url: "https://soundcloud.com/" },
  { host: "bandcamp", name: "Bandcamp", url: "https://bandcamp.com/" },
  { host: "github", name: "GitHub", url: "https://github.com/" },
  { host: "etsy", name: "Etsy", url: "https://etsy.com/" },
  { host: "bsky", name: "Bluesky", url: "https://bsky.app/profile/" },
];

export function platformAt(link: string): SocialPlatform | undefined {
  if (!URL.canParse(link)) return;
  const labels = new URL(link).hostname.toLowerCase().split(".");
  if (labels.length === 3 && labels[1] === "bandcamp") return platforms.find(({ host }) => host === "bandcamp");
  const host = labels[0] === "www" ? labels[1] : labels[0];
  return platforms.find((platform) => platform.host === host);
}

export function socialLinkValue(platform: SocialPlatform | undefined, typed: string): string | undefined {
  const link = `${platform?.url ?? ""}${typed}`;
  return /\.(zip|exe|pdf|dmg|msi|apk|rar|7z|tar|gz|iso|docx?|xlsx?|pptx?|mp4|mp3)$/i.test(link) ? undefined : link;
}
