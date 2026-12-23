import type { GameRecord } from "@/discord/games";
import type { MessageKey } from "@/i18n";
import { isRetired, steamStoreURL } from "./storeLinks";

export type ReviewTone = "none" | "positive" | "mixed" | "negative";
export interface ReviewSummary { label: MessageKey; tone: ReviewTone }

export function reviewSummary(rating: number | null | undefined, count: number | null | undefined, recent: boolean): ReviewSummary {
  if (rating == null || count == null || count < 10) return { label: "CLMt8J", tone: "none" };
  const some = recent ? 0 : 50, many = recent ? 100 : 500;
  if (rating >= 80) return { tone: "positive", label: count < some ? "ZUkFtr" : count < many || rating < 95 ? "EkOVg+" : "75sx1S" };
  if (rating >= 70) return { tone: "positive", label: "M7Z09a" };
  if (rating >= 40) return { tone: "mixed", label: "c8yuHR" };
  if (rating >= 20) return { tone: "negative", label: "H0MSjG" };
  return { tone: "negative", label: count < some ? "vpLrgz" : count < many ? "5spYuX" : "A8uk5J" };
}

export interface SteamReview { title: MessageKey; tooltip: MessageKey; rating?: number | null; count?: number | null; summary: ReviewSummary }

export function steamReviews(game: GameRecord): SteamReview[] {
  if (!steamStoreURL(game)) return [];
  const steam = game.reviews?.steam;
  const rows: SteamReview[] = [];
  const recent = reviewSummary(steam?.recent_rating, steam?.recent_rating_count, true);
  if (recent.tone !== "none") {
    rows.push({ title: "MQGNsN", tooltip: "TzvC0k", rating: steam?.recent_rating, count: steam?.recent_rating_count, summary: recent });
  }
  const localized = steam?.localized_rating != null && (steam.localized_rating_count ?? 0) >= 200 && (steam.rating_count ?? 0) >= 2000;
  const rating = localized ? steam.localized_rating : steam?.rating, count = localized ? steam.localized_rating_count : steam?.rating_count;
  rows.push({ title: localized ? "aWb+V4" : "8e4LiB", tooltip: localized ? "EOfrwm" : "lzANJ/", rating, count, summary: reviewSummary(rating, count, false) });
  return rows;
}

export function showsOpenCritic(game: GameRecord, mobileReviews: number) {
  return (!isRetired(game) || mobileReviews > 0) && game.reviews?.opencritic != null && !!game.opencritic_url && URL.canParse(game.opencritic_url);
}
