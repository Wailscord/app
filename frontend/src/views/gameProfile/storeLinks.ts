import type { ComponentType } from "react";
import type { GameRecord } from "@/discord/games";
import type { MessageKey } from "@/i18n";
import {
  AppleNeutralIcon, BattlenetNeutralIcon, BlueskyNeutralIcon, EpicGamesNeutralIcon, FacebookNeutralIcon, FandomNeutralIcon, GlobeEarthIcon,
  GooglePlayNeutralIcon, InstagramNeutralIcon, ItchNeutralIcon, MinecraftNeutralIcon, RedditNeutralIcon, RiotGamesNeutralIcon, RobloxNeutralIcon,
  SteamNeutralIcon, TwitchNeutralIcon, XboxNeutralIcon, XNeutralIcon, YoutubeNeutralIcon, type IconProps,
} from "@/icons";

export interface GameLink { url: string; label: MessageKey; icon: ComponentType<IconProps> }
export interface StoreLink extends GameLink { action: MessageKey }

const abandoned = 4;
const steam = 13, epic = 16;
const epicGames = new Set(["1402418703554842694", "356877880938070016"]);

function webURL(url: string) {
  if (!URL.canParse(url)) return;
  const parsed = new URL(url);
  return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : undefined;
}

const sku = (game: GameRecord, distributor: string) =>
  game.third_party_skus?.find((entry) => entry.distributor === distributor && entry.id?.trim())?.id ?? undefined;

export function isRetired(game: GameRecord) {
  return game.steam_release_status === abandoned;
}

export function steamStoreURL(game: GameRecord) {
  if (isRetired(game)) return;
  const website = game.websites?.find((site) => site.category === steam && webURL(site.url))?.url;
  const editions = game.third_party_skus?.filter((entry) => entry.distributor === "steam" && entry.id?.trim()) ?? [];
  if (editions.length > 1 && website) return website;
  const id = editions[0]?.id;
  return id ? steamURL(id) : website;
}

const mobileStores = {
  app_store: { categories: [10, 11], hosts: ["apps.apple.com", "itunes.apple.com"], distributor: "apple_app_store",
    label: "LVy7Ug", icon: AppleNeutralIcon, url: (id: string) => `https://apps.apple.com/app/id${id}` },
  google_play: { categories: [12], hosts: ["play.google.com"], distributor: "google_play",
    label: "V6rllO", icon: GooglePlayNeutralIcon, url: (id: string) => `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}` },
} as const;
export type MobileStore = keyof typeof mobileStores;

export function mobileStoreLink(game: GameRecord, key: MobileStore): GameLink | undefined {
  const { categories, hosts, distributor, label, icon, url } = mobileStores[key];
  for (const category of categories) {
    const site = game.websites?.find((entry) => entry.category === category && hosts.some((host) => host === webURL(entry.url)?.hostname));
    if (site) return { url: site.url, label, icon };
  }
  const id = sku(game, distributor);
  return id ? { url: url(id), label, icon } : undefined;
}

const sites: [number, MessageKey, ComponentType<IconProps>][] = [
  [1, "fOUKvg", GlobeEarthIcon], [4, "FjyREK", FacebookNeutralIcon], [5, "INic4y", XNeutralIcon], [8, "cgR+IK", InstagramNeutralIcon],
  [9, "lNmxbE", YoutubeNeutralIcon], [19, "D/PHq5", BlueskyNeutralIcon], [14, "Hgb+fc", RedditNeutralIcon], [6, "7xtz4G", TwitchNeutralIcon],
  [22, "pJ+P+h", RobloxNeutralIcon], [15, "nOrtg9", ItchNeutralIcon], [2, "xDtQAQ", FandomNeutralIcon],
];

export function gameLinks(game: GameRecord): GameLink[] {
  const links = sites.flatMap(([category, label, icon]) => (game.websites ?? [])
    .filter((site) => site.category === category && webURL(site.url)).map(({ url }) => ({ url, label, icon })));
  for (const key of ["app_store", "google_play"] as const) {
    const link = mobileStoreLink(game, key);
    if (link) links.push(link);
  }
  return links;
}

const stores: Partial<Record<number, Omit<StoreLink, "url">>> = {
  [steam]: { label: "FsANs4", action: "P+ePTG", icon: SteamNeutralIcon },
  [epic]: { label: "ZbBMHa", action: "BwX0UW", icon: EpicGamesNeutralIcon },
  20: { label: "A7grp+", action: "x9at20", icon: BattlenetNeutralIcon },
  21: { label: "h6MapL", action: "528nvc", icon: RiotGamesNeutralIcon },
  22: { label: "pJ+P+h", action: "tYxpdf", icon: RobloxNeutralIcon },
  23: { label: "HZbmO+", action: "WWTqYn", icon: MinecraftNeutralIcon },
};

const passURL = (id: string) => `https://www.xbox.com/games/store/title/${encodeURIComponent(id)}?ocid=discord7937464`;
const steamURL = (id: string) => `https://store.steampowered.com/app/${encodeURIComponent(id)}`;

const distributors: { id: string; label: MessageKey; action: MessageKey; icon: ComponentType<IconProps>; url(sku: string): string }[] = [
  { id: "xbox_game_pass", label: "QpN/Iz", action: "s7+3um", icon: XboxNeutralIcon, url: passURL },
  { id: "steam", label: "FsANs4", action: "L1N2gh", icon: SteamNeutralIcon, url: steamURL },
];

export function distributorLinks(game: GameRecord): StoreLink[] {
  return distributors.flatMap(({ id, url, ...link }) => {
    const found = sku(game, id);
    return found ? [{ ...link, url: url(found) }] : [];
  });
}

export function storeLinks(game: GameRecord): StoreLink[] {
  const links: StoreLink[] = [];
  const pass = sku(game, "xbox_game_pass");
  if (pass) links.push({ label: "QpN/Iz", action: "8JZmmF", icon: XboxNeutralIcon, url: passURL(pass) });
  const listed = game.websites?.find((site) => site.category === steam && webURL(site.url))?.url;
  const store = isRetired(game) ? undefined : listed ?? steamStoreURL(game);
  if (store && stores[steam]) links.push({ ...stores[steam], url: store });
  for (const { category, url } of game.websites ?? []) {
    const store = category == null || category === steam || (category === epic && !epicGames.has(game.id)) ? undefined : stores[category];
    if (store && webURL(url)) links.push({ ...store, url });
  }
  return links;
}
