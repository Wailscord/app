import type { CurrentUser } from "@/discord/types";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";

export const badgeId = {
  nitro: 1, booster: 12, quests: 14, april: 15, orbs: 16, gifting: 17,
  streaming: 19, gameTime: 20, gameVariety: 21, staff: 22, void: 23,
} as const;

export interface BadgeOwner { id: string; name: string }

type TierKey = number | string;
interface Art {
  simple_icon_url?: string | null;
  complex_icon_static_url?: string | null;
  complex_icon_animated_url?: string | null;
  rarity?: number | null;
}
interface Tier extends Art {
  key: TierKey;
  name?: string | null;
  owned: boolean;
  milestone_text?: string | null;
  requirements?: { threshold?: number | null }[];
}
interface Progress {
  current: number;
  floor?: number | null;
  threshold?: number | null;
  progress_helper_text?: string | null;
}
export interface DirectoryBadge extends Art {
  badge_id: number;
  name: string;
  description?: string | null;
  info_label?: string | null;
  owned: boolean;
  hidden?: boolean | null;
  auto_unhidden?: boolean;
  is_earnable?: boolean;
  has_updates?: boolean;
  current_tier?: TierKey | null;
  next_tier?: TierKey | null;
  previous_acked_tier?: TierKey | null;
  obtained_at?: string | null;
  tier_obtained_at?: Record<TierKey, string | null> | null;
  tiers?: Tier[] | null;
  progress?: Progress[] | null;
  stats?: { unit: string; value: number }[] | null;
}

const artURL = /^https:\/\/cdn\.discordapp\.com\/(?:badge-icons\/[a-f0-9]{32}|assets\/content\/[a-f0-9]{64}|assets\/[a-f0-9]{16})\.(?:png|webp|svg|gif)$/;
export function badgeArt(...urls: (string | null | undefined)[]) {
  return urls.find((url): url is string => typeof url === "string" && artURL.test(url));
}

const text = (value: unknown) => value == null || typeof value === "string";
function parseBadge(badge: DirectoryBadge) {
  if (!Number.isInteger(badge?.badge_id) || badge.badge_id < 1 || badge.badge_id > badgeId.void ||
    typeof badge.name !== "string" || !badge.name || typeof badge.owned !== "boolean" ||
    badge.hidden != null && typeof badge.hidden !== "boolean" || !text(badge.description) || !text(badge.info_label) ||
    badge.tiers != null && (!Array.isArray(badge.tiers) || !badge.tiers.every((tier: Tier) =>
      (typeof tier?.key === "string" || Number.isSafeInteger(tier?.key)) && text(tier.name) && text(tier.milestone_text))) ||
    badge.progress != null && (!Array.isArray(badge.progress) || !badge.progress.every((item: Progress) =>
      Number.isFinite(item?.current) && text(item.progress_helper_text)))) throw new Error("Invalid badge");
  return badge;
}

const path = "/users/@me/badges";
export async function fetchBadges(session: PrivatePanelSession) {
  const body = await session.request<unknown>("GET", path);
  session.assertCurrent();
  return parseCatalog(body);
}

export function parseCatalog(value: unknown) {
  const body = value as { badges?: DirectoryBadge[] } | null;
  if (!Array.isArray(body?.badges)) throw new Error("Invalid badge catalog");
  const seen = new Set<number>();
  for (const badge of body.badges) {
    const { badge_id } = parseBadge(badge);
    if (seen.has(badge_id)) throw new Error("Duplicate badge");
    seen.add(badge_id);
  }
  return body.badges;
}

export async function acknowledgeBadge(session: PrivatePanelSession, badge: DirectoryBadge) {
  const id = parseBadge(badge).badge_id;
  if (badge.has_updates !== true) return badge;
  await session.request("POST", `${path}/${id}/acknowledge`);
  session.assertCurrent();
  try {
    const detail = await session.request<DirectoryBadge>("GET", `${path}/${id}`);
    session.assertCurrent();
    if (parseBadge(detail).badge_id === id) return detail;
  } catch {
    session.assertCurrent();
  }
  return { ...badge, has_updates: false, previous_acked_tier: null };
}

export function badgeTier(badge: DirectoryBadge, key: TierKey | null | undefined) {
  return badge.tiers?.find((tier) => tier.key === key);
}

export function obtainedAt(badge: DirectoryBadge) {
  const date = (badge.current_tier != null ? badge.tier_obtained_at?.[badge.current_tier] : null) ?? badge.obtained_at;
  if (typeof date === "string" && Number.isFinite(Date.parse(date))) return date;
}

export interface BadgeMeter {
  current?: Tier;
  next: Tier;
  helper?: string | null;
  percent?: number;
  indeterminate: boolean;
}

export function progressMeter(badge: DirectoryBadge, personalized: boolean): BadgeMeter | "consent" | undefined {
  const id = badge.badge_id;
  if (!personalized && (id === badgeId.streaming || id === badgeId.gameTime || id === badgeId.gameVariety)) return "consent";
  const next = badgeTier(badge, badge.next_tier);
  if (!badge.owned || !next) return;
  const progress = badge.progress?.[0];
  const start = progress?.floor ?? 0;
  const end = progress?.threshold ?? next.requirements?.[0]?.threshold;
  const current = progress?.current ?? 0;
  const percent = end != null && Number.isFinite(end) && Number.isFinite(start) && end > start
    ? Math.max(0, Math.min(100, 100 * (current - start) / (end - start))) : undefined;
  return { current: badgeTier(badge, badge.current_tier), next, helper: progress?.progress_helper_text,
    percent, indeterminate: !!progress && percent == null };
}

export function canReorder(user: CurrentUser | undefined) {
  if (user?.perks == null) return user?.premium_type === 2;
  const perks = user.perks;
  if (typeof perks !== "object" || !("active_perks_bitmask" in perks) || !Array.isArray(perks.active_perks_bitmask)) return false;
  const word: unknown = perks.active_perks_bitmask[0];
  if (typeof word !== "string" && !(typeof word === "number" && Number.isSafeInteger(word))) return false;
  return /^\d{1,20}$/.test(String(word)) && (BigInt(word) & (1n << 8n)) !== 0n;
}

export interface BadgeLayout { visible: number[]; hidden: number[] }
export function badgeLayout(owned: DirectoryBadge[]): BadgeLayout {
  const layout: BadgeLayout = { visible: [], hidden: [] };
  for (const badge of owned) {
    if (badge.badge_id !== badgeId.staff) layout[badge.hidden ? "hidden" : "visible"].push(badge.badge_id);
  }
  return layout;
}

export function moveBadge(layout: BadgeLayout, from: number, to: number) {
  const visible = layout.visible.slice();
  const [id] = visible.splice(from, 1);
  visible.splice(to, 0, id);
  return { ...layout, visible };
}

export function toggleBadge(layout: BadgeLayout, id: number, reorder: boolean, original: BadgeLayout) {
  const showing = layout.hidden.includes(id);
  const hidden = showing ? layout.hidden.filter((item) => item !== id) : [...layout.hidden, id];
  const visible = reorder ? (showing ? [...layout.visible, id] : layout.visible.filter((item) => item !== id))
    : [...original.visible, ...original.hidden].filter((item) => !hidden.includes(item));
  return { visible, hidden };
}

export function badgeChanges(original: BadgeLayout, draft: BadgeLayout, reorder: boolean) {
  const changed: { display_order?: number[]; hidden_badges?: number[] } = {};
  if (reorder && (original.visible.length !== draft.visible.length || draft.visible.some((id, i) => original.visible[i] !== id))) {
    changed.display_order = draft.visible;
  }
  if (original.hidden.length !== draft.hidden.length || draft.hidden.some((id) => !original.hidden.includes(id))) {
    changed.hidden_badges = draft.hidden;
  }
  return changed;
}
