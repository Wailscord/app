import { useLayoutEffect, useRef, useState } from "react";
import { useEscapeLayer } from "@/components/common";
import type { CurrentUser, Member } from "@/discord/types";
import { t } from "@/i18n";
import type { useGuilds } from "@/stores";
import type { UserProfile } from "@/stores/actions";
import { saveProfile, type ProfileChanges } from "@/stores/actions/account";
import { wearFields, type WearChanges } from "@/stores/actions/profileSelection";
import { defaultAvatarURL, displayAvatarURL, memberBannerURL, userBannerURL } from "@/utils";
import { sameNameStyle, validNameStyle } from "@/utils/displayNameOptions";
import { animatedImage } from "@/utils/imageType";
import { isProfileColor, profileThemeColors } from "@/utils/profileColors";
import { profileImages, profilePronouns } from "@/views/profile/profileStore";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import type { PreviewProfile } from "./ProfilePreview";
import { useProfileWear, type WearDraft } from "./profileWear";
import { useProfileTag } from "./ServerTagSetting";

export type PendingProfile = ProfileChanges & { wear?: WearDraft; error?: string; bannerDescription?: string };

function changedFields(draft: ProfileChanges, saved: Required<Omit<ProfileChanges, keyof WearChanges | "avatarOrigin">>) {
  const changes: ProfileChanges = {};
  for (const field of ["name", "bio", "pronouns"] as const) {
    const value = draft[field];
    if (value === undefined || value === saved[field]) continue;
    const normalized = field === "bio" ? value : value.trim();
    if (normalized !== saved[field]) changes[field] = normalized;
  }
  for (const field of ["avatar", "banner", "primaryGuildId"] as const) {
    if (draft[field] !== undefined && draft[field] !== saved[field]) changes[field] = draft[field];
  }
  if (changes.avatar && draft.avatarOrigin) changes.avatarOrigin = draft.avatarOrigin;
  if (draft.accentColor !== undefined && draft.accentColor !== saved.accentColor) changes.accentColor = draft.accentColor;
  if (draft.displayNameStyles !== undefined && !sameNameStyle(draft.displayNameStyles, saved.displayNameStyles)) {
    changes.displayNameStyles = draft.displayNameStyles;
  }
  const theme = draft.themeColors;
  if (theme !== undefined && (theme?.[0] !== saved.themeColors?.[0] || theme?.[1] !== saved.themeColors?.[1])) {
    changes.themeColors = theme;
  }
  return changes;
}

type Drafts = Record<string, PendingProfile | undefined>;

export function useProfileDraft(userId: string, scope: string, editing: boolean, start: () => Drafts, current: () => () => boolean) {
  const [drafts, setDrafts] = useState<Drafts>(start);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const draft = drafts[scope];

  function edit(changes: PendingProfile) {
    setDrafts((prev) => ({ ...prev, [scope]: { ...prev[scope], ...changes, error: undefined } }));
  }

  function reset() {
    setDrafts((prev) => ({ ...prev, [scope]: undefined }));
  }

  useEscapeLayer((e) => {
    if (!saving && !e.isComposing) reset();
  }, !editing && (!!draft || saving));

  async function save(changes: ProfileChanges) {
    if (pending.current) return false;
    pending.current = true;
    setSaving(true);
    const open = current(), valid = () => mounted.current && open();
    try {
      await saveProfile(userId, scope === "main" ? undefined : scope, changes, valid);
      if (!valid()) return false;
      reset();
      return true;
    } catch (err) {
      if (!valid()) return false;
      const error = changes.displayNameStyles !== undefined || wearFields.some((key) => changes[key] !== undefined)
        ? t("iufib1") : err instanceof Error ? err.message : String(err);
      setDrafts((prev) => ({ ...prev, [scope]: { ...prev[scope], error } }));
      return false;
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return { draft, saving, edit, reset, save, otherDrafts: Object.keys(drafts).some((key) => key !== scope && drafts[key]) };
}

function profileAppearance(user: CurrentUser, guildId: string | undefined, member: Member | undefined, profile: UserProfile | undefined, draft: ProfileChanges | undefined) {
  const images = profileImages(profile, user, member);
  const main = profile?.user_profile;
  const rawAccent = main?.accent_color === undefined ? user.accent_color : main.accent_color;
  const mainTheme = profileThemeColors(main?.theme_colors === undefined ? user.theme_colors : main.theme_colors);
  const saved = {
    ...(guildId ? images.server : images.main),
    accentColor: isProfileColor(rawAccent) ? rawAccent : null,
    themeColors: guildId ? profileThemeColors((profile?.guild_member_profile ?? member)?.theme_colors) : mainTheme,
  };
  const avatar = draft?.avatar ?? (!guildId && draft?.avatar === null
    ? defaultAvatarURL(user.id, user.discriminator)
    : displayAvatarURL(user, draft?.avatar === undefined ? images.server : undefined, guildId, true, 80));
  const banner = draft?.banner ?? (guildId && draft?.banner === undefined && images.server.banner
    ? memberBannerURL(guildId, user.id, images.server.banner, true)
    : !guildId && draft?.banner === null ? undefined : userBannerURL(user.id, images.main.banner, true));
  return {
    saved, avatar, banner,
    accent: draft?.accentColor === undefined ? saved.accentColor : draft.accentColor,
    theme: draft?.themeColors === undefined ? saved.themeColors : draft.themeColors,
    inherited: guildId ? mainTheme : null,
  };
}

function profileFields(user: CurrentUser, member: Member | undefined, profile: UserProfile | undefined, server: boolean) {
  const mainBio = typeof profile?.user_profile?.bio === "string" ? profile.user_profile.bio : user.bio ?? "";
  const guildBio = profile?.guild_member_profile?.bio ?? member?.bio;
  const nick = member ? member.nick : profile?.guild_member?.nick;
  const { main: mainPronouns, server: guildPronouns } = profilePronouns(profile, user.pronouns, member?.pronouns);
  const loaded = profile?.guild_member?.display_name_styles;
  const override = member ? member.display_name_styles : validNameStyle(loaded) ? loaded : null;
  return {
    mainBio, mainPronouns,
    saved: {
      name: server ? (typeof nick === "string" ? nick : "") : user.global_name ?? "",
      bio: server ? (typeof guildBio === "string" ? guildBio : "") : mainBio,
      pronouns: server ? guildPronouns : mainPronouns,
      displayNameStyles: (server ? override : user.display_name_styles) ?? null,
    },
  };
}

export function useProfileForm(user: CurrentUser, username: string, server: boolean, guildId: string | undefined, guilds: ReturnType<typeof useGuilds>,
  member: Member | undefined, profile: UserProfile | undefined, draft: PendingProfile | undefined) {
  const { mainBio, mainPronouns, saved: fields } = profileFields(user, member, profile, server);
  const pronouns = draft?.pronouns ?? fields.pronouns;
  const name = draft?.name ?? fields.name;
  const bio = draft?.bio ?? fields.bio;
  const fallbackName = server ? user.global_name ?? username : username;
  const { saved, avatar, banner, accent, theme, inherited } = profileAppearance(user, guildId, member, profile, draft);
  const palette = useAvatarPalette(avatar);
  const tag = useProfileTag(guilds, user, draft?.primaryGuildId);
  const style = draft?.displayNameStyles === undefined ? fields.displayNameStyles : draft.displayNameStyles;
  const changes = changedFields(draft ?? {}, { ...saved, ...fields, primaryGuildId: tag.saved });
  const premium = user.premium_type ?? profile?.premium_type;
  const nitro = premium === 2;
  const canAnimate = nitro || premium === 1;
  const preview: PreviewProfile = {
    user, username, guildId, avatar, banner, tag: tag.selected,
    themeColors: nitro ? theme ?? inherited ?? palette : null, accent: (nitro ? theme ?? inherited : null)?.[0] ?? accent ?? palette[0],
    name: name.trim() || fallbackName, bio: server && !bio ? mainBio : bio, pronouns: pronouns.trim() || (server ? mainPronouns : ""),
    styles: style ?? (server ? user.display_name_styles : null),
    equipped: profile,
  };
  const wear = useProfileWear(preview, member, draft?.wear);
  Object.assign(changes, wear.changes);
  const locked = (changes.displayNameStyles != null && user.premium_type !== 2)
    || (!nitro && (changes.themeColors != null || changes.banner != null || (server && changes.avatar != null)))
    || (!canAnimate && changes.avatar != null && (animatedImage(changes.avatar) || changes.avatarOrigin?.archived?.storageHash.startsWith("a_")));
  return { changes, locked: locked || wear.invalid, wear, name, fallbackName, mainPronouns, pronouns, fields, style,
    mainBio, bio, saved, nitro, canAnimate, accent, theme, inherited, palette, tag, main: wear.main };
}
