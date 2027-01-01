import { useEffect, useRef, useState } from "react";
import { announce } from "@/components/common/announce";
import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import { showToast } from "@/extensions/registry";
import type { WearKind } from "@/stores/actions/profileInventory";
import { useGuild, useGuilds } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { useCan } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useProfileDraft, useProfileForm } from "@/views/settings/useProfileForm";
import { useBadgeDraft } from "../badges/useBadgeDraft";
import { useUserProfile } from "../profileStore";
import { useNitroPreview } from "./useNitroPreview";

export type Picker = "avatar" | "banner" | "style" | WearKind;
export type MyProfile = ReturnType<typeof useMyProfile>;

export function useMyProfile(user: CurrentUser, guildId: string | undefined, setGuildId: (id?: string) => void) {
  const guilds = useGuilds();
  const guild = useGuild(guildId);
  const member = useMember(guild?.id, user.id);
  const { profile, loading, failed } = useUserProfile(user.id, guild?.id, { type: "modal" });
  const hidden = useStreamerMode(hidePersonalInformation);
  const [picker, pick] = useState<Picker>();
  const [emphasized, emphasize] = useState(false);
  const timer = useRef<number>(undefined);
  const { draft, saving, edit, reset, save } = useProfileDraft(user.id, guild?.id ?? "main", () => ({}), () => () => true);
  const form = useProfileForm(user, user.username, !!guild, guild?.id, guilds, member, profile, draft);
  const mayChange = useCan(Permissions.CHANGE_NICKNAME, guild), mayManage = useCan(Permissions.MANAGE_NICKNAMES, guild);
  const preview = useNitroPreview(form.wear.preview, form.nitro);
  const badges = useBadgeDraft(user.id);
  const edited = Object.keys(form.changes).length > 0, dirty = edited || badges.dirty;
  const disabled = loading || saving || !!failed || !!guild && (!member?.joined_at || !!member.pending);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function canLeave() {
    if (!dirty && !saving) return true;
    announce(`${t("GP7JLE")} ${t("gKoO1D")}`);
    emphasize(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => emphasize(false), 2500);
    return false;
  }
  return {
    user, guild, form, badges, draft, saving, disabled, dirty, hidden, picker, pick, emphasized, preview, edit, canLeave,
    editing: !hidden && !failed && !preview.active,
    canNickname: !guild || mayChange || mayManage,
    valid: !edited || !disabled && !form.locked && !form.tag.invalid,
    look: preview.active ? preview.look : form.wear.preview,
    select(id?: string) { if (canLeave()) setGuildId(id); },
    reset() {
      emphasize(false);
      badges.reset();
      reset();
    },
    async save() {
      const saved = !edited || await save(form.changes);
      if (!saved) showToast(t(guild ? "s35OuK" : "84MExs"), { kind: "error" });
      return saved && badges.save();
    },
  };
}
