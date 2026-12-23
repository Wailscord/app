import type { MessageKey } from "@/i18n";

const metadataProviders = new Set(["bluesky", "steam", "reddit", "twitter_legacy", "twitter", "paypal", "ebay", "tiktok", "letterboxd", "mastodon"]);

export function supportsConnectionMetadata(type: string) {
  return metadataProviders.has(type);
}

export interface ConnectionStat {
  label: MessageKey;
  count?: number;
  percent?: boolean;
  game?: "HKUEZo" | "C8p1Sh";
}

export interface ConnectionMetadata {
  stats: ConnectionStat[];
  createdAt?: Date;
  twitterVerified: boolean;
}

export function connectionMetadata(type: string, value: unknown): ConnectionMetadata | undefined {
  if (value == null || typeof value !== "object" || Array.isArray(value) || type === "contacts") return;
  const data = value as Record<string, unknown>;
  const stats: ConnectionStat[] = [];
  function count(key: string, label: MessageKey, game?: ConnectionStat["game"]) {
    const raw = data[key];
    if (typeof raw !== "number" && !(typeof raw === "string" && /^\d+$/.test(raw))) return;
    const n = Number(raw);
    if (Number.isSafeInteger(n) && n >= 0) stats.push({ label, count: n, game });
  }
  function flag(key: string, label: MessageKey) {
    if (data[key] === "1") stats.push({ label });
  }
  switch (type) {
    case "reddit":
      count("total_karma", "SbCNox");
      flag("gold", "06rDHU");
      flag("mod", "oWM95M");
      break;
    case "steam":
      count("game_count", "ZatMuX");
      count("item_count_dota2", "Y88M5x", "HKUEZo");
      count("item_count_tf2", "Y88M5x", "C8p1Sh");
      break;
    case "letterboxd":
      count("watches", "Ck2y4x");
      count("films_in_diary_this_year", "5JpDYR");
      break;
    case "bluesky": case "twitter": case "mastodon":
      count("statuses_count", "wJZw02");
      count("followers_count", "grbQMy");
      break;
    case "paypal": flag("verified", "IhXLyx"); break;
    case "ebay": {
      const raw = data.positive_feedback_percentage;
      if (typeof raw === "number" || (typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw))) {
        const n = Number(raw);
        if (n > 0 && n <= 100) stats.push({ label: "YmL22d", count: n, percent: true });
      }
      flag("top_rated_seller", "TEEYwa");
      break;
    }
    case "tiktok":
      count("follower_count", "O0/8iD");
      count("following_count", "ftf12v");
      count("likes_count", "tEyTTp");
      flag("verified", "QHHwRR");
      break;
  }
  const twitterVerified = type === "twitter" && data.verified === "1";
  let createdAt: Date | undefined;
  if (typeof data.created_at === "string" && /^\d{4}-\d\d-\d\d(?:T|$)/.test(data.created_at)) {
    const date = new Date(data.created_at);
    if (Number.isFinite(date.getTime())) createdAt = date;
  }
  if (stats.length || createdAt || twitterVerified) return { stats, createdAt, twitterVerified };
}
