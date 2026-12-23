import type { BrowserConnectionProvider } from "@/discord/connections";
import { type IconProps, BattlenetNeutralIcon, BlueskyNeutralIcon, CrunchyrollNeutralIcon, EpicGamesNeutralIcon, FacebookNeutralIcon, InstagramNeutralIcon, MastodonNeutralIcon, PlaystationNeutralIcon, RedditNeutralIcon, RobloxNeutralIcon, RiotGamesNeutralIcon, SpotifyBrandIcon, SteamNeutralIcon, TiktokNeutralIcon, TwitchNeutralIcon, XboxNeutralIcon, XNeutralIcon, YoutubeNeutralIcon } from "@/icons";
import { a11y, iconSize } from "@/icons/icon";
import type { ConsoleProvider } from "@/stores/consoleConnectionAuthorization";
import type { ComponentType } from "react";

function GitHubMark({ size = "md", color = "currentColor", width: w, height: h, ...rest }: IconProps) {
  const { width, height } = iconSize(size, w, h);
  return <svg {...a11y(rest)} width={width} height={height} viewBox="0 0 24 24" fill={color}>
    <path d="M12 .5a11.8 11.8 0 0 0-3.73 23c.6.1.82-.25.82-.57v-2.2c-3.34.72-4-1.42-4-1.42-.55-1.38-1.34-1.75-1.34-1.75-1.1-.74.08-.73.08-.73 1.21.08 1.85 1.23 1.85 1.23 1.07 1.84 2.82 1.31 3.5 1 .11-.78.42-1.31.76-1.62-2.67-.3-5.47-1.33-5.47-5.9 0-1.3.47-2.37 1.24-3.21-.12-.31-.54-1.53.12-3.17 0 0 1-.32 3.3 1.22a11.6 11.6 0 0 1 6 0c2.3-1.54 3.3-1.22 3.3-1.22.66 1.64.24 2.86.12 3.17.77.84 1.23 1.91 1.23 3.21 0 4.58-2.81 5.59-5.48 5.89.43.37.81 1.1.81 2.22v3.28c0 .32.22.68.83.57A11.8 11.8 0 0 0 12 .5Z" />
  </svg>;
}

export type ConnectionProvider = BrowserConnectionProvider | ConsoleProvider | "domain";

const pickerMarks = {
  bluesky: ["2709f058378a099d.svg"],
  letterboxd: ["6b6632ec799ccf64.svg", "4f8b8634a81979a6.svg"],
  paypal: ["dcb64a4ff8f61b2c.svg"],
  reddit: ["adfd927dcc2049a5.svg"],
  steam: ["1f7ec18f3695d4cf.svg", "dbfa31449965dbd5.svg"],
  twitter: ["a61999ae9bfb9658.svg", "5cf814b9693aac47.svg"],
  ebay: ["b28a7a265581b6e3.svg"],
  crunchyroll: ["94ef3e8b7fa85a2e.svg"],
  playstation: ["eed203a7ec517e23.svg", "792da49081c21457.svg"],
  spotify: ["d5719388ffc613da.svg"],
  xbox: ["c4f09fda61827e19.svg", "0133fed7d4dc775c.svg"],
  "amazon-music": ["e3c4aacc1a54395d.svg"],
  bungie: ["099cd81cf3b4cc98.svg", "5b0c8422db0e5507.svg"],
  domain: ["b4376756bcbbf1ef.svg", "10d4972595802406.svg"],
  epicgames: ["199eceff4fca1a0c.svg", "4fb7893066c0ef83.svg"],
  facebook: ["17be29f77bee4405.svg"],
  github: ["a35ff3e86ffa1eb2.svg", "4db64e0649c64e7e.svg"],
  roblox: ["a4d8e9b0404a2d00.svg", "e04a073ed006173a.svg"],
  twitch: ["4fda00c96319c8ae.svg"],
  youtube: ["0fa530ba9c04ac32.svg"],
} satisfies Partial<Record<ConnectionProvider, [string, string?]>>;

export const pickerProviders = Object.keys(pickerMarks) as (keyof typeof pickerMarks)[];

export const connectionMarks: Record<ConnectionProvider, [string, string?]> = {
  ...pickerMarks,
  battlenet: ["163c8cb9220efc74.svg"],
  riotgames: ["772307b7d902b47b.svg"],
};

export function isConnectionProvider(value: string): value is ConnectionProvider {
  return Object.hasOwn(connectionMarks, value);
}

export const providers: Record<string, [string, ComponentType<IconProps>?]> = {
    letterboxd: ["Letterboxd"], meta_quest_or_horizon: ["Meta Quest"],
    "amazon-music": ["Amazon Music"], battlenet: ["Battle.net", BattlenetNeutralIcon], bluesky: ["Bluesky", BlueskyNeutralIcon],
    bungie: ["Bungie.net"], contacts: ["Contact Sync"], crunchyroll: ["Crunchyroll", CrunchyrollNeutralIcon], domain: ["Domain"],
    ebay: ["eBay"], epicgames: ["Epic Games", EpicGamesNeutralIcon], facebook: ["Facebook", FacebookNeutralIcon],
    github: ["GitHub", GitHubMark], instagram: ["Instagram", InstagramNeutralIcon], leagueoflegends: ["League of Legends"],
    mastodon: ["Mastodon", MastodonNeutralIcon], paypal: ["PayPal"], playstation: ["PlayStation Network", PlaystationNeutralIcon],
    reddit: ["Reddit", RedditNeutralIcon], roblox: ["Roblox", RobloxNeutralIcon], riotgames: ["Riot Games", RiotGamesNeutralIcon],
    samsung: ["Samsung Galaxy"], skype: ["Skype"], soundcloud: ["SoundCloud"], spotify: ["Spotify", SpotifyBrandIcon],
    steam: ["Steam", SteamNeutralIcon], tiktok: ["TikTok", TiktokNeutralIcon], twitch: ["Twitch", TwitchNeutralIcon],
    twitter: ["X", XNeutralIcon], xbox: ["Xbox", XboxNeutralIcon], youtube: ["YouTube", YoutubeNeutralIcon],
};
