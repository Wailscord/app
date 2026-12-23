import type { Member, User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import type { UserProfile } from "@/stores/actions/misc";
import { Kind } from "@/stores/actions/shop";
import { validNameStyle, type NameEffect, type NameFont, type NameStyle } from "@/utils/displayNameOptions";
import { snowflake } from "@/utils/snowflake";
import type { ProfileData } from "./useProfileData";

export const fontLabels: Record<NameFont, MessageKey> = {
  11: "ZEL6mz", 12: "KMR8rT", 3: "rN7cuX", 4: "CbHHnL", 6: "iEcEKO", 7: "DL7jLZ",
  8: "jq4aRp", 10: "jV9DN4", 13: "RP8HFf", 14: "pwbAIk", 15: "Llo/Ia", 16: "t9Les4",
};
export const effectLabels: Record<NameEffect, MessageKey> = {
  1: "OpWJ3f", 2: "i9e/u1", 3: "x68b1F", 4: "otpeeM", 5: "cjQOKb", 8: "x9Gtie", 7: "/M7psm",
};

export function styleDescription(style: NameStyle) {
  return t("DC7gJB", { fontName: t(fontLabels[style.font_id]), effectName: t(effectLabels[style.effect_id]) });
}

export interface StyleSource {
  owner: User;
  style: NameStyle;
  placement: "top" | "submenu";
}

export function styleSource(viewer: string | null, user: User | undefined, member: Member | undefined, bucket: number, enabled: boolean): StyleSource | undefined {
  if (!enabled || !viewer || !user || viewer === user.id || (bucket !== 1 && bucket !== 2)) return;
  const style = member?.display_name_styles ?? user.display_name_styles;
  if (validNameStyle(style)) return { owner: user, style, placement: bucket === 1 ? "top" : "submenu" };
}

type LookKind = typeof Kind.decoration | typeof Kind.nameplate | typeof Kind.effect | typeof Kind.frame;
export interface Equipped { id: string; kind: LookKind }

export interface ActiveItem extends Equipped { expires: number }

export function activeItem(item: unknown, kind: LookKind, now: number): ActiveItem | undefined {
  if (!item || typeof item !== "object" || !("sku_id" in item) || !snowflake(item.sku_id)) return;
  const end = "expires_at" in item ? item.expires_at : undefined;
  const expires = end == null ? Infinity : typeof end === "number" && Number.isFinite(end) ? (end < 1e12 ? end * 1000 : end)
    : typeof end === "string" ? Date.parse(end) : NaN;
  if (expires > now) return { id: item.sku_id, kind, expires };
}

export function profileItem(profile: UserProfile | undefined, kind: typeof Kind.effect | typeof Kind.frame, now: number, scope?: "main" | "guild") {
  if (!profile || profile.private) return;
  const field = kind === Kind.effect ? "profile_effect" : "profile_frame";
  for (const part of [scope === "main" ? undefined : profile.guild_member_profile, scope === "guild" ? undefined : profile.user_profile]) {
    const rows = part?.collectibles;
    const equipped = Array.isArray(rows) ? rows.findLast((item) => item?.type === kind) : part?.[field];
    const slot = activeItem(equipped, kind, now);
    if (slot) return slot;
  }
}

export function equippedItems({ user, member, profile, isSelf }: Pick<ProfileData, "user" | "member" | "profile" | "isSelf">): Equipped[] {
  if (!user || isSelf) return [];
  const now = Date.now();
  const result: Equipped[] = [];
  function add(item?: ActiveItem) {
    if (item && !result.some((row) => row.id === item.id)) result.push({ id: item.id, kind: item.kind });
  }
  add(activeItem(member?.avatar_decoration_data ?? user.avatar_decoration_data, Kind.decoration, now));
  add(activeItem(member?.collectibles?.nameplate ?? user.collectibles?.nameplate, Kind.nameplate, now));
  add(profileItem(profile, Kind.effect, now));
  add(profileItem(profile, Kind.frame, now));
  return result;
}
