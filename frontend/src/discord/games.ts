import type { DirectoryApplication } from "./appDirectory";
import type { User } from "./types";

export interface GameStatistic { applicationId: string; playedAt: number; duration: number }
export interface GameAsset { type: "hash" | "url"; value: string }
export interface GameRecord {
  id: string; name: string; description?: string | null; game_flags?: number; l30_rank?: number | null;
  linked_applications?: { id: string; type: number }[];
  community_guild_ids?: string[];
  shop_collection_ids?: string[];
  media?: { icon?: GameAsset; cover?: GameAsset; banner?: GameAsset; artwork?: GameAsset[] };
  screenshot_urls?: string[]; websites?: { url: string; category?: number }[];
  first_release_date?: string | number; genres?: number[]; platforms?: number[];
  companies?: { name: string; roles: number[] }[];
  trailers?: { application_id: string; id: string; width: number; height: number }[];
  third_party_skus?: { distributor: string; id?: string | null }[];
  steam_release_status?: number | null;
  opencritic_url?: string | null;
  reviews?: {
    steam?: {
      rating?: number | null; rating_count?: number | null; recent_rating?: number | null; recent_rating_count?: number | null;
      localized_rating?: number | null; localized_rating_count?: number | null;
    } | null;
    opencritic?: { top_critic_rating?: number | null; top_critic_rating_count?: number | null; tier?: number | null } | null;
    app_store?: { rating?: number | null; rating_count?: number | null } | null;
    google_play?: { rating?: number | null; rating_count?: number | null } | null;
  } | null;
  content_classification?: {
    developer_age_restricted?: boolean;
    discord_classifications?: number | string;
    agency_ratings?: { esrb?: { rating: number }; gop?: { classification: number }; igdb?: { themes?: number[] } };
  } | null;
}
export interface ApplicationRecord {
  id: string; name: string; icon?: string | null; description?: string | null; type?: number;
  cover_image?: string | null;
  bot?: Pick<User, "id" | "banner">;
  parent_id?: string | null;
  conjure_project_id?: string | null;
  flags?: number; flags_new?: number | string;
  primary_sku_id?: string | null;
  embedded_surfaces?: number[] | null;
  embedded_activity_config?: DirectoryApplication["embedded_activity_config"];
  content_classification?: DirectoryApplication["content_classification"];
  connection_entrypoint_url?: string | null;
  linked_games?: { id: string; type?: number; application?: ApplicationRecord }[];
}

export function canonicalGameId(app: ApplicationRecord) {
  return app.type === 5 ? app.id : app.linked_games?.find((link) => link.application?.type === 5)?.id;
}

export function gameProfileId(path: string): string | undefined {
  return /^\/games\/([1-9]\d{0,19})(?:\/[a-zA-Z0-9-]+)?$/.exec(path)?.[1];
}

export function gameIsRestricted(game: GameRecord, nsfwAllowed: boolean | null | undefined): boolean {
  return nsfwAllowed === false && restrictedClassification(game.content_classification);
}

export function restrictedClassification(classification: GameRecord["content_classification"]) {
  const ratings = classification?.agency_ratings;
  const flags = classification?.discord_classifications ?? 0;
  if (typeof flags === "string" ? !/^\d+$/.test(flags) : !Number.isSafeInteger(flags)) return true;
  return classification?.developer_age_restricted === true || (BigInt(flags) & 25n) !== 0n ||
    ratings?.esrb?.rating === 5 || ratings?.gop?.classification === 1 || ratings?.igdb?.themes?.includes(21) === true;
}

export function canOpenGameProfile(game: GameRecord, nsfwAllowed: boolean | null | undefined): boolean {
  return ((game.game_flags ?? 0) & 1) === 0 && !gameIsRestricted(game, nsfwAllowed);
}
