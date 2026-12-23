import { trustedOrigins, trustedProtocols } from "@/markdown/links";

const nativeTrustedLinks: Record<string, true> = {
  "https://account.riotgames.com/#connected-accounts": true,
  "https://aes.sgp.pvp.net/providers/discord/link/v1": true,
  "https://aes.sgp.pvp.net/providers/discord/link/v1?origin=Discord": true,
  "https://marvelrivals.com/discord": true,
  "https://wutheringwaves-dc.kurogames-global.com/": true,
  "https://id.embark.games/id/connected-platforms": true,
  "https://myaccount.ea.com/am/ui/connected-accounts": true,
  "https://playbpsr.com/discord_bind": true,
  "https://infinitynikki.infoldgames.com/proj/dcbd.html": true,
  "https://vrchat.com/home/profile": true,
  "https://account.1047games.com/": true,
  "https://discord.facepunch.com/": true,
  "https://account.battle.net/connections/discord": true,
};
const nativeTrustedDomains: Record<string, true> = {
  "discord.gg": true, "discord.gift": true, "discord.new": true, "media.discordapp.net": true,
  "open.spotify.com": true, "www.spotify.com": true,
};

export function isTrustedExternalLink(url: URL, account: string): boolean {
  if (url.username || url.password) return false;
  if (url.protocol !== "https:" && url.protocol !== "http:") return Boolean(account) && trustedProtocols(account).includes(url.protocol);
  if (Object.hasOwn(nativeTrustedLinks, url.href) || Object.hasOwn(nativeTrustedDomains, url.hostname) || /(?:^|\.)(?:discordapp|discord|discordmerch)\.com$/i.test(url.hostname)) return true;
  if (url.protocol === "https:" && url.host === "conjure.city" && /^\/([0-9]{17,20})\/[a-z0-9-]{1,48}(?:\/([A-Za-z0-9_-]{16,200}\.[A-Za-z0-9_-]{16,64}))?\/?$/.test(url.pathname)) return true;
  if (!account) return false;
  return trustedOrigins(account).some((origin) => {
    try {
      const stored = new URL(origin);
      return (stored.protocol === "https:" || stored.protocol === "http:") && !stored.username && !stored.password && stored.hostname === url.hostname;
    } catch { return false; }
  });
}
