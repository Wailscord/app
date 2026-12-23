export const standardBadges = [6, 0, 7, 8, 1, 2, 4, 5, 9, 3];
export const tagPacks = [
  { feature: "GUILD_TAGS_BADGE_PACK_PETS", badges: [21, 22, 23, 24, 25] },
  { feature: "GUILD_TAGS_BADGE_PACK_FLEX", badges: [26, 27, 28, 29, 30] },
  { feature: "GUILD_TAGS_BADGE_PACK_PLANT", badges: [31, 32, 33, 34, 35] },
  { feature: "GUILD_TAGS_BADGE_PACK_CREEPY_CRAWLIES", badges: [36, 37, 38, 39, 40] },
];

export interface ServerTagFields {
  tag: string | null;
  badge: number | null;
  badge_color_primary: string | null;
  badge_color_secondary: string | null;
}

export function tagColor(value: unknown): value is string | null {
  return value === null || typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

export function validServerTag(draft: ServerTagFields, features: readonly string[], previous: ServerTagFields) {
  const { tag, badge } = draft;
  if (!features.includes("GUILD_TAGS") || !tagColor(draft.badge_color_primary) || !tagColor(draft.badge_color_secondary)) return false;
  if (tag !== null && (typeof tag !== "string" || !tag.length || tag.length > 4 || tag !== previous.tag && !/^[\p{L}\p{N}]+$/u.test(tag))) return false;
  if (badge === null) return previous.badge === null;
  if (standardBadges.includes(badge)) return true;
  if (badge === previous.badge && (tag === null || badge >= 10 && badge <= 20)) return true;
  return tagPacks.some((pack) => pack.badges.includes(badge) && features.includes(pack.feature));
}
