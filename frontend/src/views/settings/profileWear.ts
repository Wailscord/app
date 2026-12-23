import type { Member, User } from "@/discord/types";
import { useDeadline } from "@/components/common/useDeadline";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { canWearPremium, type Wearable, type WearKind } from "@/stores/actions/profileInventory";
import { wearFields, type WearChanges } from "@/stores/actions/profileSelection";
import { Kind, itemImage } from "@/stores/actions/shop";
import { avatarDecorationURL } from "@/utils/cdn";
import { activeItem, profileItem } from "@/views/profile/look";
import type { PreviewProfile } from "./ProfilePreview";

export type WearDraft = Partial<Record<WearKind, Wearable | null>>;
const kinds = [Kind.decoration, Kind.nameplate, Kind.effect, Kind.frame] as const;

function decoration(user: Pick<User, "avatar_decoration_data"> | undefined, now: number, animate: boolean) {
  const data = user?.avatar_decoration_data;
  if (activeItem(data, Kind.decoration, now)) return avatarDecorationURL(data?.asset, 96, animate);
}

export function previewWearable(profile: PreviewProfile, kind: WearKind, choice: Wearable | null): PreviewProfile {
  const main = profile.mainUser ?? profile.user;
  if (kind === Kind.decoration) {
    const animate = profile.animateDecoration !== false;
    const src = choice ? itemImage(choice.item, animate) : profile.guildId ? decoration(main, Date.now(), animate) : undefined;
    return { ...profile, decoration: src };
  }
  if (kind === Kind.nameplate) {
    const item = choice?.item;
    const nameplate = item ? { sku_id: item.sku_id, asset: item.asset ?? item.sku_id, label: item.label ?? choice.name,
      palette: item.palette ?? "", expires_at: Number.isFinite(choice.expires) ? choice.expires : undefined }
      : profile.guildId ? main.collectibles?.nameplate : undefined;
    return { ...profile, mainUser: main, user: { ...profile.user, collectibles: { ...profile.user.collectibles, nameplate } } };
  }
  return { ...profile, layers: { ...profile.layers, [kind]: choice?.item ?? null } };
}

export function useProfileWear(base: PreviewProfile, member: Member | undefined, draft: WearDraft | undefined) {
  const { user, guildId, equipped } = base;
  const now = Date.now();
  const identity = guildId ? member : user;
  const part = guildId ? "guild" : "main";
  const slots = [activeItem(identity?.avatar_decoration_data, Kind.decoration, now), profileItem(equipped, Kind.effect, now, part),
    activeItem(identity?.collectibles?.nameplate, Kind.nameplate, now), profileItem(equipped, Kind.frame, now, part)];
  const main = activeItem(user.avatar_decoration_data, Kind.decoration, now);
  let deadline = main?.expires ?? Infinity;
  const selected: Record<WearKind, string | null> = { 0: null, 1: null, 2: null, 3: null };
  const changes: WearChanges = {};
  let invalid = false;
  const animateDecoration = !useReducedMotion();
  let preview: PreviewProfile = { ...base, mainUser: user, animateDecoration,
    decoration: decoration(member, now, animateDecoration) ?? decoration(user, now, animateDecoration) };
  if (guildId && slots[Kind.nameplate]) preview.user = { ...user, collectibles: member?.collectibles };
  for (const kind of kinds) {
    const saved = slots[kind], pending = draft?.[kind];
    if (saved) deadline = Math.min(deadline, saved.expires);
    selected[kind] = saved?.id ?? null;
    if (pending === undefined) continue;
    const id = pending?.item.sku_id ?? null;
    if (id === selected[kind]) continue;
    selected[kind] = changes[wearFields[kind]] = id;
    if (pending && (!pending.owned || pending.expires <= now || pending.premium && !canWearPremium(user))) {
      invalid = true;
      continue;
    }
    if (pending) deadline = Math.min(deadline, pending.expires);
    preview = previewWearable(preview, kind, pending);
  }
  useDeadline(deadline);
  const mainItems: Record<WearKind, string | undefined> = {
    0: main?.id, 1: profileItem(equipped, Kind.effect, now, "main")?.id,
    2: activeItem(user.collectibles?.nameplate, Kind.nameplate, now)?.id, 3: profileItem(equipped, Kind.frame, now, "main")?.id,
  };
  return { preview, selected, changes, invalid, main: mainItems, defaultDecoration: !!main && !!user.avatar_decoration_data?.asset };
}
