import type { CurrentUser, DisplayNameStyles, Member, User } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { sameNameStyle, validNameStyle } from "@/utils/displayNameOptions";
import { animatedImage } from "@/utils/imageType";
import { isProfileColor, profileThemeColors, type ProfileTheme } from "@/utils/profileColors";
import { snowflake } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { getGuild, isJoinedGuild, isUnavailable } from "../guild";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { assertTagAvailable } from "../primaryGuild";
import { currentAvatar, invalidateRecentAvatars, loadRecentAvatars, useRecentAvatars, type RecentAvatar } from "../recentAvatars";
import { getCurrentUser, useUserStore } from "../user";
import { DiscordAPIError, responseInSession } from "./messages";
import { privatePanelSession } from "./privatePanelSession";
import { confirmedEquipment, identitySelection, prepareEquipment, sameEquipment } from "./profileEquipment";
import { confirmSelection, wearFields, type WearChanges } from "./profileSelection";

export function maskContact(field: "email" | "phone", value: string) {
  const end = field === "email" ? value.lastIndexOf("@") : value.length - 4;
  if (end <= 0) return "*".repeat(value.length);
  return "*".repeat(end) + value.slice(end);
}

export async function resendVerificationEmail(accountId: string) {
  const user = getCurrentUser();
  if (user?.id !== accountId || !user.email || user.verified) throw new DOMException("Verification is no longer needed", "AbortError");
  const auth = useUserStore.getState().authSession;
  const generation = useLurkingStore.getState().generation;
  const email = user.email;
  await responseInSession(DiscordService.resendVerificationEmail(accountId));
  const current = getCurrentUser();
  if (auth !== useUserStore.getState().authSession || generation !== useLurkingStore.getState().generation ||
      current?.id !== accountId || current.email !== email || current.verified) {
    throw new DOMException("The account changed", "AbortError");
  }
}

export async function savePrimaryGuild(userId: string, id: string | null, mounted: () => boolean = () => true) {
  assertTagAvailable(userId, id);
  const tag = id && getGuild(id)?.profile?.tag;
  const session = privatePanelSession(() => mounted() && (!id || getGuild(id)?.profile?.tag === tag));
  const result = await session.request<Pick<User, "primary_guild" | "clan"> & { id?: string }>("PUT", "/users/@me/clan", {
    identity_guild_id: id, identity_enabled: id !== null,
  }, undefined, () => assertTagAvailable(userId, id));
  session.assertCurrent();
  assertTagAvailable(userId, id);
  if (result?.id != null && result.id !== userId) throw new DOMException("The account changed", "AbortError");
  const confirmed = result?.primary_guild === undefined ? result?.clan : result.primary_guild;
  if (confirmed === undefined || (id === null ? confirmed?.identity_enabled : !confirmed?.identity_enabled || confirmed.identity_guild_id !== id)) {
    throw new Error(t("4sILBU"));
  }
  emit("USER_UPDATE", { id: userId, primary_guild: confirmed, clan: confirmed });
}

export interface ProfileChanges extends WearChanges {
  name?: string;
  displayNameStyles?: DisplayNameStyles | null;
  bio?: string;
  pronouns?: string;
  avatar?: string | null;
  avatarOrigin?: { archived: RecentAvatar; description?: never } | { description: string; archived?: never };
  banner?: string | null;
  accentColor?: number | null;
  themeColors?: ProfileTheme | null;
  primaryGuildId?: string | null;
}

function confirmTarget(result: Partial<CurrentUser & Member>, userId: string, guildId: string | undefined, identity: boolean) {
  if (!result || typeof result !== "object" || Array.isArray(result) ||
    result.guild_id != null && result.guild_id !== guildId || result.id != null && result.id !== userId ||
    result.user_id != null && result.user_id !== userId || result.user != null && result.user.id !== userId ||
    identity && (guildId ? (result.user?.id ?? result.user_id) !== userId : result.id !== userId)) {
    throw new Error(t("4sILBU"));
  }
}

async function checkArchive(archived: RecentAvatar) {
  if (!currentAvatar(archived)) throw new Error(t("fZRH9P"));
  await loadRecentAvatars();
  if (useRecentAvatars.getState().status !== "ready" || !currentAvatar(archived)) throw new Error(t("fZRH9P"));
}

function profilePayload(guildId: string | undefined, changes: ProfileChanges, premium: number | undefined) {
  let style = changes.displayNameStyles;
  const identity: Record<string, unknown> = {};
  if (changes.name !== undefined) identity[guildId ? "nick" : "global_name"] = changes.name || null;
  const archived = changes.avatarOrigin?.archived;
  if (changes.avatarOrigin && !changes.avatar) throw new Error("Invalid avatar.");
  const requiresNitro = changes.banner != null || guildId && changes.avatar != null;
  const animated = archived ? archived.storageHash.startsWith("a_") : changes.avatar && animatedImage(changes.avatar);
  if (premium !== 2 && (requiresNitro || animated && premium !== 1)) {
    throw new Error("Check your permissions and Nitro subscription.");
  }
  const identityKeys = Object.keys(identity);
  if (changes.avatar !== undefined) {
    identityKeys.push("avatar");
    if (archived) identity.avatar_id = archived.id;
    else {
      identity.avatar = changes.avatar;
      if (changes.avatarOrigin) identity.avatar_description = changes.avatarOrigin.description;
    }
  }
  if (style !== undefined) {
    if (style !== null) {
      if (!validNameStyle(style)) throw new Error(t("4sILBU"));
      if (premium !== 2) throw new Error("Display name styles require Nitro.");
      style = { font_id: style.font_id, effect_id: style.effect_id, colors: [...style.colors] };
    }
    identity.display_name_font_id = style?.font_id ?? null;
    identity.display_name_effect_id = style?.effect_id ?? null;
    identity.display_name_colors = style?.colors ?? null;
  }

  const profile: Record<string, unknown> = {};
  for (const field of ["bio", "pronouns"] as const) {
    const value = changes[field];
    if (value !== undefined) profile[field] = guildId && !value ? null : value;
  }
  if (changes.banner !== undefined) profile.banner = changes.banner;
  if (changes.accentColor !== undefined) {
    if (guildId || (changes.accentColor !== null && !isProfileColor(changes.accentColor))) throw new Error("Invalid banner color.");
    profile.accent_color = changes.accentColor;
  }
  if (changes.themeColors !== undefined) {
    if (changes.themeColors !== null) {
      if (!profileThemeColors(changes.themeColors)) throw new Error("Invalid profile theme.");
      if (premium != null && premium !== 2) throw new Error("Profile themes require Nitro.");
    }
    profile.theme_colors = changes.themeColors ?? (guildId ? [null, null] : null);
  }
  return { profile, identity, identityKeys, style };
}

function confirmedStyle(saved: DisplayNameStyles | null | undefined, style: DisplayNameStyles | null) {
  if (saved != null && !validNameStyle(saved) || !sameNameStyle(saved, style)) throw new Error(t("4sILBU"));
  return style;
}

function profileError(error: unknown, body: Record<string, unknown>, onlyAvatar: boolean) {
  if (error instanceof DiscordAPIError) {
    if (error.status === 403 && error.code === 50013 && (body.theme_colors || body.banner || body.avatar || body.avatar_id || body.display_name_font_id)) {
      return new Error("Check your permissions and Nitro subscription.");
    }
    if (error.status === 400 && error.code === 50035 && (body.avatar || body.avatar_id) && onlyAvatar) return new Error("Invalid avatar.");
  }
  return error;
}

function confirmAvatar(avatar: unknown) {
  if (!avatar || typeof avatar !== "string") throw new Error(t("4sILBU"));
  invalidateRecentAvatars();
}

function equipmentDraft(changes: ProfileChanges) {
  const draft: WearChanges = {};
  for (const key of wearFields) if (changes[key] !== undefined) draft[key] = changes[key];
  return draft;
}

export async function saveProfile(userId: string, guildId: string | undefined, changes: ProfileChanges, mounted: () => boolean = () => true): Promise<void> {
  if (guildId !== undefined && !snowflake(guildId)) throw new Error(t("RW4lJz"));
  const premium = getCurrentUser()?.premium_type;
  const { profile, identity, identityKeys, style } = profilePayload(guildId, changes, premium);
  const equipment = equipmentDraft(changes);
  const selecting = Object.keys(equipment).length > 0;
  if (selecting) identitySelection(identity, equipment, guildId);
  const target = () => guildId ? getMember(guildId, userId) : getCurrentUser();
  const original = target();
  function editable() {
    const user = getCurrentUser();
    if (!mounted() || !user || user.id !== userId || user.premium_type !== premium) return false;
    const current = target();
    if (!current || (guildId && (!isJoinedGuild(guildId) || isUnavailable(guildId) || current.pending ||
      !current.joined_at || current.joined_at !== original?.joined_at))) return false;
    if (selecting && (!original || !sameEquipment(original, current, equipment))) return false;
    return style === undefined || sameNameStyle(current.display_name_styles, original?.display_name_styles) ||
      sameNameStyle(current.display_name_styles, style);
  }
  const session = privatePanelSession(editable);
  session.assertCurrent();
  const archived = changes.avatarOrigin?.archived;
  if (archived) await checkArchive(archived);
  const { primaryGuildId } = changes;
  if (primaryGuildId !== undefined) {
    if (guildId) throw new Error("Server tags can only be changed on the main profile.");
    assertTagAvailable(userId, primaryGuildId);
  }
  const tag = primaryGuildId && getGuild(primaryGuildId)?.profile?.tag;
  const selection = selecting ? await prepareEquipment(session, equipment, guildId) : undefined;
  const profileKeys = Object.keys(profile);
  if (selection?.selected) profile.collectibles_sku_ids = selection.selected.map((row) => row.sku_id);

  let updated = false;
  async function patch(path: string, body: Record<string, unknown>, keys: string[]) {
    let result: Partial<CurrentUser & Member>;
    try {
      result = await session.request("PATCH", path, body, undefined, () => {
        if (archived && !currentAvatar(archived)) throw new DOMException("Avatar changed", "AbortError");
        selection?.beforeWrite();
      });
    } catch (error) {
      throw profileError(error, body, keys.length === 1 && style === undefined && !selecting);
    }
    session.assertCurrent();
    confirmTarget(result, userId, guildId, body === identity);
    const fields: Record<string, unknown> = {};
    const current = target();
    for (const key of keys) {
      if (Object.hasOwn(result, key) && current?.[key] === original?.[key]) fields[key] = result[key];
    }
    if (body === profile && selection?.selected) {
      if ((result.guild_id ?? undefined) !== guildId) throw new Error(t("4sILBU"));
      confirmSelection(selection.selected, result.collectibles);
    }
    if (body === identity && (body.avatar_id || body.avatar)) confirmAvatar(result.avatar);
    if (body === identity && selecting && current) Object.assign(fields, confirmedEquipment(current, result, equipment));
    if (body === identity && style !== undefined) fields.display_name_styles = confirmedStyle(result.display_name_styles, style);
    if (guildId) emit("GUILD_MEMBER_UPDATE", { ...fields, user_id: userId, guild_id: guildId });
    else emit("USER_UPDATE", { ...fields, id: userId });
    updated = true;
  }

  try {
    if (profileKeys.length || selection?.selected) await patch(guildId ? `/guilds/${guildId}/profile/@me` : "/users/@me/profile", profile, profileKeys);
    if (identityKeys.length || style !== undefined || equipment.decorationSkuId !== undefined || equipment.nameplateSkuId !== undefined) {
      await patch(guildId ? `/guilds/${guildId}/members/@me` : "/users/@me", identity, identityKeys);
    }
    if (primaryGuildId !== undefined) {
      session.assertCurrent();
      if (primaryGuildId && getGuild(primaryGuildId)?.profile?.tag !== tag) throw new Error(t("RW4lJz"));
      await savePrimaryGuild(userId, primaryGuildId, editable);
      updated = true;
    }
  } finally {
    if (updated) {
      session.assertCurrent();
      emit("USER_PROFILE_UPDATE", { user: { id: userId } });
    }
  }
}
