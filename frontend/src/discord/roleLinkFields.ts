import type { MessageKey } from "@/i18n";
import type { RoleRequirement } from "./roleConnections";

export const comparison = { equal: 1, notEqual: 2, less: 3, greater: 4 } as const;
export interface AppRoleField {
  type: number;
  key: string;
  name: string;
  description?: string;
}
export interface LinkField {
  key: string;
  operator: number;
  toggle: boolean;
  labels: { name: MessageKey; description: MessageKey; game?: MessageKey } | AppRoleField;
}

const numeric = (key: string, name: MessageKey, description: MessageKey, game?: MessageKey, operator: number = comparison.greater): LinkField =>
  ({ key, labels: { name, description, game }, operator, toggle: false });
const flag = (key: string, name: MessageKey, description: MessageKey): LinkField =>
  ({ key, labels: { name, description }, operator: comparison.equal, toggle: true });
const age = numeric("created_at", "zdXqG9", "QPrntS");
const fields: Record<string, LinkField[]> = {
  bluesky: [age, numeric("followers_count", "IE0T3q", "Zwey2Z"), numeric("statuses_count", "LLE+Up", "UK2/m/")],
  letterboxd: [numeric("watches", "JJsanW", "puprVb"), numeric("films_in_diary_this_year", "iaqt14", "brEM45")],
  steam: [age, numeric("game_count", "gLs17E", "BWDpbu"), numeric("item_count_dota2", "j1Gf2n", "OGUX78", "HKUEZo"),
    numeric("item_count_tf2", "j1Gf2n", "Eq7h8E", "C8p1Sh")],
  twitter: [age, numeric("followers_count", "wbvDM5", "Zwey2Z"), numeric("statuses_count", "1B3DVi", "lrmh/U"), flag("verified", "yz2CIA", "E2iT8K")],
  reddit: [age, numeric("total_karma", "3Xsrov", "A4zKul"), flag("mod", "oWM95M", "0cKdka"), flag("gold", "06rDHU", "kCAN58")],
  paypal: [age, flag("verified", "IhXLyx", "0JyE8I")],
  ebay: [age, numeric("positive_feedback_percentage", "AuMxfz", "IpQ4E8"), numeric("unique_positive_feedback_count", "WzvoSi", "RH3VAx"),
    numeric("unique_negative_feedback_count", "VuSFzp", "sn3m7v", undefined, comparison.less), flag("top_rated_seller", "TEEYwa", "39wASN")],
  tiktok: [flag("verified", "QHHwRR", "E2iT8K"), numeric("follower_count", "WUSIHj", "Zwey2Z"),
    numeric("following_count", "w1IVQk", "Ueeex/"), numeric("likes_count", "1cFXJu", "uq2UuO")],
};

export const linkProviders = ["crunchyroll", "playstation", "spotify", "xbox", "amazon-music", "bungie", "domain", "epicgames",
  "facebook", "github", "roblox", "twitch", "youtube", "bluesky", "ebay", "letterboxd", "paypal", "reddit", "steam", "twitter"];

const appOperators = [0, comparison.less, comparison.greater, comparison.equal, comparison.notEqual,
  comparison.less, comparison.greater, comparison.equal, comparison.notEqual];
export function linkFields(type: string, metadata?: AppRoleField[] | null): LinkField[] {
  if (type !== "application") return Object.hasOwn(fields, type) ? fields[type] : [];
  const result: LinkField[] = [];
  if (Array.isArray(metadata)) for (const labels of metadata) {
    if (!labels || !Number.isInteger(labels.type) || !appOperators[labels.type] || typeof labels.key !== "string" || !labels.key ||
      typeof labels.name !== "string" || !labels.name || labels.description != null && typeof labels.description !== "string" ||
      result.some((item) => item.key === labels.key)) continue;
    result.push({ labels, key: labels.key, operator: appOperators[labels.type], toggle: labels.type >= 7 });
  }
  return result;
}

export function displayThreshold(operator: number, value = "0") {
  const n = Math.round(Number(value));
  if (operator === comparison.greater) return Math.max(1, n + 1);
  if (operator === comparison.less) return Math.max(0, n - 1);
  return n;
}

export function threshold(rule: RoleRequirement, field: LinkField, n: number): RoleRequirement {
  const { connection_type, application_id } = rule;
  const { operator } = field;
  const value = operator === comparison.greater ? Math.max(0, n - 1) : operator === comparison.less ? Math.max(1, n + 1) : n;
  if (!Number.isSafeInteger(value)) throw new RangeError("Invalid role threshold");
  return { connection_type, ...(application_id && { application_id }), connection_metadata_field: field.key, operator, value: String(value) };
}
