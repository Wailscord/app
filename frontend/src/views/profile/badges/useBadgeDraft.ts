import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { emit } from "@/stores/dispatcher";
import { useCurrentUser } from "@/stores/user";
import type { ProfileBadge } from "../useProfileData";
import { loadUserBadges, profileBadgeId, useUserBadges } from "./catalog";
import { badgeArt, badgeChanges, badgeLayout, canReorder, type BadgeLayout, type DirectoryBadge } from "./directory";

export const useBadgeCustomizer = create(() => ({ open: false, mounted: false }));

export type BadgeDraft = ReturnType<typeof useBadgeDraft>;

function fallback(badge: DirectoryBadge): ProfileBadge {
  const art = badgeArt(badge.simple_icon_url, badge.complex_icon_static_url);
  return { id: `badge_${badge.badge_id}`, description: badge.name, icon: "", src: art && proxied(art) };
}

export function draftBadges(badges: ProfileBadge[], owned: DirectoryBadge[], layout: BadgeLayout): ProfileBadge[] {
  const known = new Map(badges.flatMap((badge) => { const id = profileBadgeId(badge.id); return id == null ? [] : [[id, badge] as const]; }));
  const movable = new Set([...layout.visible, ...layout.hidden]);
  const fixed = badges.filter((badge) => { const id = profileBadgeId(badge.id); return id == null || !movable.has(id); });
  return [...fixed, ...layout.visible.flatMap((id) => {
    const found = known.get(id), detail = owned.find((badge) => badge.badge_id === id);
    return found ?? (detail ? [fallback(detail)] : []);
  })];
}

export function useBadgeDraft(userId: string) {
  const reorder = canReorder(useCurrentUser());
  const catalog = useUserBadges(userId);
  const owned = useMemo(() => catalog?.badges.filter((badge) => badge.owned) ?? [], [catalog]);
  const original = useMemo(() => badgeLayout(owned), [owned]);
  const [draft, edit] = useState<BadgeLayout>();
  const layout = draft ?? original;
  const changes = badgeChanges(original, layout, reorder);
  const dirty = changes.hidden_badges != null || changes.display_order != null;
  useEffect(() => { void loadUserBadges(userId); }, [userId]);
  useEffect(() => {
    useBadgeCustomizer.setState({ mounted: true });
    return () => useBadgeCustomizer.setState({ mounted: false, open: false });
  }, []);
  async function save() {
    if (!dirty) return true;
    try {
      await api("PATCH", "/users/@me/badges/settings", changes);
      await loadUserBadges(userId, true);
      emit("USER_PROFILE_UPDATE", { user: { id: userId } });
      edit(undefined);
      return true;
    } catch {
      showToast(t("4P+Xgt"), { kind: "error" });
      return false;
    }
  }
  return { owned, loaded: !!catalog, original, layout, reorder, dirty, edit, save, reset: () => edit(undefined) };
}
