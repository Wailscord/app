import { useMemo, useSyncExternalStore } from "react";
import type { Member, Relationship, User } from "@/discord/types";
import { useCurrentUser, useIsIgnored, useMember, useRelationship, useStatus, useUser, type StoredMember } from "@/stores";
import type { UserProfile } from "@/stores/actions";
import { avatarDecorationURL, displayAvatarURL, displayName, memberBannerURL, userBannerURL } from "@/utils";
import { profileColorHex, profileThemeColors, rgbHex, type ProfileTheme } from "@/utils/profileColors";
import { profileThemeStyle } from "@/utils/profileTheme";
import { getEffectiveTheme, subscribeAppearance, useLocalPrefs } from "@/views/settings/prefs";
import { useThemeEditor } from "@/views/settings/themeEditor";
import { useAvatarPalette } from "./useAvatarPalette";
import type { AvatarStatus } from "@/components/common";
import { profilePronouns, useUserProfile } from "./profileStore";

export interface ProfileBadge {
  id: string;
  description: string;
  icon: string;
  src?: string;
  link?: string;
}

interface UserProfileFields {
  bio?: string;
  banner?: string | null;
  accent_color?: number | null;
  theme_colors?: [number, number] | null;
}

export interface ProfileData {
  user: User | undefined;
  guildId?: string | null;
  isSelf: boolean;
  ignored: boolean;
  member: StoredMember | undefined;
  relationship: Relationship | undefined;
  status: string;
  profile: UserProfile | undefined;
  loading: boolean;
  loadingFriends?: boolean;
  failed?: boolean;
  bio: string;
  pronouns: string;
  banner: string | undefined;
  accent: string;
  theme: ReturnType<typeof useProfileTheme>;
  name: string;
  badges: ProfileBadge[];
  avatar: string | undefined;
  decoration: string | undefined;
}

export function presenceToAvatarStatus(status: string, streaming = false): AvatarStatus {
  if (streaming) return "streaming";
  return status === "online" || status === "idle" || status === "dnd" ? status : "offline";
}

function bannerOf(userId: string, guildId: string | null | undefined, user: User | undefined, main?: UserProfileFields, guild?: UserProfileFields) {
  if (guildId != null && guild?.banner != null) return memberBannerURL(guildId, userId, guild.banner, true, 600);
  return userBannerURL(userId, main?.banner === undefined ? user?.banner : main.banner, true, 600);
}

export function useProfileData(userId: string, guildId: string | null | undefined, type: "popout" | "modal" | "cached" = "popout"): ProfileData {
  const user = useUser(userId);
  const me = useCurrentUser();
  const member = useMember(guildId, userId);
  const relationship = useRelationship(userId);
  const ignored = useIsIgnored(userId);
  const status = useStatus(userId);
  const { profile, loading, loadingFriends, failed } = useUserProfile(userId, guildId, { bot: user?.bot === true, type });
  const main = profile?.user_profile as UserProfileFields | undefined;
  const guild = profile?.guild_member_profile as UserProfileFields | undefined;
  const pronouns = profilePronouns(profile, user?.pronouns, member?.pronouns);
  const premium = !profile?.private && profile?.premium_type === 2;
  const themeColors = premium ? profileThemeColors(guild?.theme_colors) ?? profileThemeColors(main?.theme_colors) : null;
  const avatar = user != null ? displayAvatarURL(user, member, guildId, true, 128) : undefined;
  const accent = profileColorHex(themeColors?.[0] ?? (main?.accent_color === undefined ? user?.accent_color : main.accent_color));
  const palette = useAvatarPalette(accent == null || (premium && !themeColors) ? avatar : undefined);
  const theme = useProfileTheme(premium ? themeColors ?? palette : null);
  const decorationData = (member as Member | undefined)?.avatar_decoration_data ?? user?.avatar_decoration_data;
  return {
    user,
    guildId,
    isSelf: me?.id === userId,
    ignored,
    member,
    relationship,
    status,
    profile,
    loading,
    loadingFriends,
    failed,
    bio: guild?.bio ?? main?.bio ?? "",
    pronouns: pronouns.server || pronouns.main,
    banner: bannerOf(userId, guildId, user, main, guild),
    accent: accent ?? rgbHex(palette[0]),
    theme,
    name: user != null ? displayName(user, member, relationship) : "",
    badges: (profile?.badges as ProfileBadge[] | undefined) ?? [],
    avatar,
    decoration: avatarDecorationURL(decorationData?.asset, 96, true),
  };
}

const unthemed = { className: undefined, style: undefined, theme: undefined };
const noOverride = () => undefined;

export function useProfileTheme(colors: ProfileTheme | null) {
  const sync = useLocalPrefs((s) => !!colors && s.syncProfileThemeWithUserTheme);
  const desaturate = useLocalPrefs((s) => !!colors && s.desaturateUserColors);
  const preview = useThemeEditor((s) => sync ? s.draft?.value.theme ?? s.preview?.theme : undefined);
  const effective = useSyncExternalStore(subscribeAppearance, sync ? getEffectiveTheme : noOverride, noOverride);
  const viewer = preview ?? effective;
  const primary = colors?.[0], secondary = colors?.[1];
  return useMemo(() => primary == null || secondary == null ? unthemed : profileThemeStyle(primary, secondary, viewer, desaturate),
    [primary, secondary, viewer, desaturate]);
}
