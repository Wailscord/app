import { captchaChallenge, captchaEnabled } from "../captcha";
import { ChannelType, RelationshipType, type Channel, type UserGuildSettings } from "@/discord/types";
import { canStyleTyping, readTypingStyle } from "@/discord/typingStyle";
import { isListedConversation } from "@/stores/channel";
import { getCurrentUser, getCurrentUserId } from "@/stores/user";
import { validNameStyle } from "@/utils/displayNameOptions";
import { animatedImage } from "@/utils/imageType";
import { isProfileColor, profileThemeColors } from "@/utils/profileColors";
import { activeAccount } from "../app";
import { dispatch } from "../emitter";
import { commandIndex, EMOJI_PACKS } from "../fixtures/expression";
import { GUILDS } from "../fixtures/guilds";
import { pixelRoleConnection } from "../fixtures/profileApps";
import { ALL_USERS, ME, U } from "../fixtures/users";
import { recentActivity } from "../memberActivity";
import { saveGroupIcon, saveImage } from "../media";
import { canViewGuild } from "../permissions";
import { rememberAvatar } from "../recentAvatars";
import type { MockState } from "../state";
import { iso, sf } from "../util";
import { type Req, type Route, fail, isRecord, noContent, notFound, ok, q1 } from "./core";
import { visibleConnections } from "./connections";
import { searchMembers, supplemental } from "./memberSearch";
import { bulkMemberRoutes } from "./bulkMembers";
import { moderationRoutes } from "./moderation";
import { threadRoutes } from "./threads";
import { patchCallRegion, patchVoiceMember, voiceRegions } from "./voiceMember";
import { ownedShopItem, shopDecorationAsset } from "./shop";
import { mockProfileContent, profileContentRoutes } from "./profileContent";
import { mockVisibleBadges } from "./profileBadges";
import { backgroundRoutes } from "./videoBackgrounds";

const USERS = new Map(ALL_USERS.map((u) => [u.id, u]));

function mutualFriends(id: string, s: MockState) {
  if (id === ME.id || USERS.get(id)?.bot) return [];
  return s.relationships.filter((r) => r.type === RelationshipType.FRIEND && r.id !== id).slice(0, 3).map((r) => USERS.get(r.id));
}

function note(r: Req, s: MockState) {
  const id = r.params[0];
  if (!USERS.has(id)) return notFound("User");
  if (r.method === "GET") {
    const value = s.notes.get(id);
    return value == null ? notFound("Note") : ok({ user_id: ME.id, note_user_id: id, note: value });
  }
  const value = r.body.note;
  if (typeof value !== "string" || value.length > 256) return fail(400, 50035, "Invalid note.");
  if (value) s.notes.set(id, value);
  else s.notes.delete(id);
  dispatch("USER_NOTE_UPDATE", { id, note: value || null });
  return noContent();
}

function profile(r: Req, s: MockState) {
  const id = r.params[0] === "@me" ? ME.id : r.params[0];
  const user = USERS.get(id);
  if (user == null) return notFound("User");
  const guild = GUILDS.find((g) => g.id === q1(r, "guild_id"));
  const m = guild?.members.find((m) => m.user_id === id);
  const bio = id === ME.id ? ME.bio : user.bot ? "Use `/ping` to check latency or `/echo` to repeat a message." : "Coffee, code and side projects.\nUsually around in **Wailscord Lounge**.";
  return ok({
    user: { ...user, bio, premium_type: user.premium_type ?? 0 },
    user_profile: { bio, pronouns: id === U.nova.id ? "she/her" : id === ME.id ? ME.pronouns ?? "" : "", accent_color: user.accent_color ?? null, banner: user.banner ?? null, theme_colors: user.theme_colors ?? null, popout_animation_particle_type: null, profile_effect: null, collectibles: id === ME.id ? structuredClone(s.shop.profileCollectibles) : [], emoji: null, guild_id: null },
    guild_member: m != null ? { ...m, user } : undefined,
    guild_member_profile: m && guild ? { guild_id: guild.id, bio: m.bio ?? null, banner: m.banner ?? null, accent_color: null, pronouns: m.pronouns ?? null,
      theme_colors: m.theme_colors ?? null, collectibles: id === ME.id ? structuredClone(s.shop.guildCollectibles.get(guild.id) ?? []) : [] } : undefined,
    mutual_guilds: q1(r, "with_mutual_guilds") === "true" ? GUILDS.filter((g) => g.members.some((m) => m.user_id === id)).map((g) => ({ id: g.id, nick: g.members.find((m) => m.user_id === id)?.nick ?? null })) : undefined,
    mutual_friends: q1(r, "with_mutual_friends") === "true" ? mutualFriends(id, s) : undefined,
    mutual_friends_count: q1(r, "with_mutual_friends_count") === "true" ? mutualFriends(id, s).length : undefined,
    badges: id === ME.id || id === U.nova.id ? mockVisibleBadges(s) : [],
    guild_badges: [],
    ...mockProfileContent(id, s),
    connected_accounts: id === ME.id ? visibleConnections(s) : user.bot ? [] : [{ type: "github", id: id.slice(-7), name: user.username.replaceAll(".", "-"), verified: true, visibility: 1 }],
    premium_type: user.premium_type ?? 0,
    premium_since: user.premium_type ? "2023-06-11T12:05:22.000000+00:00" : null,
    premium_guild_since: user.premium_type === 2 ? "2025-03-19T15:40:05.000000+00:00" : null,
    legacy_username: id === U.milo.id ? "Milo#3821" : null,
    application: user.bot ? { id, description: bio, custom_install_url: null, flags: 565248,
      popular_application_command_ids: id === U.pingu.id ? commandIndex().application_commands.map((command) => command.id) : undefined,
      install_params: { scopes: ["bot", "applications.commands"], permissions: "2147483648" }, integration_types_config: { "0": {}, "1": {} }, verified: id === U.pingu.id } : undefined,
    application_role_connections: id === U.nova.id ? [pixelRoleConnection(user.username)] : [],
  });
}

function relationship(r: Req, s: MockState) {
  const id = r.params[0];
  const user = USERS.get(id);
  if (user == null) return notFound("User");
  if (r.method === "PUT" && captchaEnabled() && !r.captcha) return { status: 400, body: captchaChallenge() };
  const found = s.relationships.find((x) => x.id === id);
  if (r.method === "DELETE") {
    s.relationships = s.relationships.filter((x) => x.id !== id);
    dispatch("RELATIONSHIP_REMOVE", { id, type: found?.type ?? 1 });
  } else {
    const type = (r.body.type ?? (found?.type === 3 ? 1 : found?.type ?? 4)) as 1 | 2 | 3 | 4;
    const next = { id, user_id: id, type, nickname: r.body.nickname != null ? String(r.body.nickname) : found?.nickname ?? null, since: found?.since ?? iso(Date.now()), is_spam_request: false, user_ignored: found?.user_ignored ?? false, origin_application_id: null };
    if (found != null) Object.assign(found, next);
    else s.relationships.push(next);
    dispatch(r.method === "PATCH" ? "RELATIONSHIP_UPDATE" : "RELATIONSHIP_ADD", { ...next, user });
  }
  return noContent();
}

function clearOtherRequests(r: Req, s: MockState) {
  const filters = r.body?.filters;
  if (q1(r, "relationship_type") !== "3" || filters && (!Array.isArray(filters) || filters.length !== 2 || !filters.includes(1) || !filters.includes(2))) {
    return fail(400, 50035, "Expected no filters, or the pending spam and ignored ones.");
  }
  s.relationships = s.relationships.filter((rel) => {
    if (rel.type !== RelationshipType.INCOMING_REQUEST || filters && !rel.is_spam_request && !rel.user_ignored) return true;
    dispatch("RELATIONSHIP_REMOVE", { id: rel.id, type: RelationshipType.INCOMING_REQUEST });
    if (!rel.user_ignored) return false;
    rel.type = RelationshipType.NONE;
    delete rel.note;
    rel.is_spam_request = false;
    return true;
  });
  return noContent();
}

function ignore(r: Req, s: MockState) {
  const id = r.params[0];
  if (!USERS.has(id) || id === ME.id) return notFound("User");
  const existing = s.relationships.find((rel) => rel.id === id);
  const ignored = r.method === "PUT";
  if (existing != null) {
    if (!ignored && existing.type === RelationshipType.NONE) s.relationships = s.relationships.filter((rel) => rel !== existing);
    else existing.user_ignored = ignored;
  } else if (ignored) {
    s.relationships.push({ id, user_id: id, type: RelationshipType.NONE, nickname: null, since: iso(Date.now()), is_spam_request: false, user_ignored: true, origin_application_id: null });
  }
  return noContent();
}

function friendRequest(r: Req, s: MockState) {
  const u = ALL_USERS.find((u) => u.username.toLowerCase() === String(r.body.username).toLowerCase());
  if (u == null) return fail(400, 80004, "No users with DiscordTag exist");
  return relationship({ ...r, params: [u.id], body: { type: 4 } }, s);
}

function safetyWarning({ params: [id, action], body }: Req, s: MockState) {
  const index = s.privateChannels.findIndex(channel => channel.id === id && channel.type === ChannelType.DM);
  const channel = s.privateChannels[index];
  const warnings = channel?.safety_warnings;
  if (!warnings?.length) return notFound("Safety Warning");
  if (action === "safety-warning/report-false-positive") return warnings.some(w => w.type === 2 || w.type === 3)
    ? noContent() : notFound("Safety Warning");
  const ids = body.warning_ids;
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !warnings.some(w => w.id === id))) {
    return fail(400, 50035, "Unknown safety warning");
  }
  const updated = { ...channel, safety_warnings: warnings.map(w => ids.includes(w.id) ? { ...w, dismiss_timestamp: iso(Date.now()) } : w) };
  s.privateChannels[index] = updated;
  s.channels.set(id, updated);
  dispatch("CHANNEL_UPDATE", updated);
  return noContent();
}

function dismissGroupWarning({ params: [id] }: Req, s: MockState) {
  const index = s.privateChannels.findIndex((channel) => channel.id === id && channel.type === ChannelType.GROUP_DM);
  if (index < 0) return notFound("Group DM");
  const updated = { ...s.privateChannels[index], blocked_user_warning_dismissed: true };
  s.privateChannels[index] = updated;
  s.channels.set(id, updated);
  dispatch("CHANNEL_UPDATE", updated);
  return noContent();
}

function leaveGroups({ body }: Req, s: MockState) {
  const ids = body.channel_ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000) {
    return fail(400, 50035, "Invalid group selection");
  }
  const selected = new Set(ids);
  const groups = s.privateChannels.filter(row => selected.has(row.id));
  if (groups.length !== ids.length || groups.some(row => row.type !== ChannelType.GROUP_DM || !isListedConversation(row))) {
    return notFound("Group DM");
  }
  s.privateChannels = s.privateChannels.filter(row => !selected.has(row.id));
  for (const group of groups) {
    s.channels.delete(group.id);
    dispatch("CHANNEL_DELETE", group);
  }
  return noContent();
}

export function openDM({ body: { recipients } }: Pick<Req, "body">, s: MockState) {
  if (!Array.isArray(recipients) || recipients.length > 9 || new Set(recipients).size !== recipients.length) {
    return fail(400, 50035, "Choose at most 9 different recipients.");
  }
  if (recipients.some((id) => id === ME.id || !USERS.has(id))) return notFound("User");
  const group = recipients.length !== 1;
  if (group) {
    if (recipients.some((id) => !s.relationships.some((rel) => rel.id === id && rel.type === 1))) {
      return fail(403, 50007, "You can only add friends to a group DM.");
    }
  } else {
    const old = s.privateChannels.find((c) => c.type === 1 && c.recipient_ids?.[0] === recipients[0]);
    if (old != null) return ok({ ...old, recipients: [USERS.get(recipients[0])] });
  }
  return ok(createPrivateChannel(recipients, group, s));
}

function createPrivateChannel(recipients: string[], group: boolean, s: MockState) {
  const channel: Channel = { id: sf(Date.now(), s.channels.size), type: group ? 3 : 1, ...(group && { owner_id: ME.id }), recipient_ids: recipients, last_message_id: null, flags: 0 };
  s.privateChannels.push(channel);
  s.channels.set(channel.id, channel);
  s.messages.set(channel.id, []);
  const wire = { ...channel, recipients: recipients.map((id) => USERS.get(id)) };
  dispatch("CHANNEL_CREATE", wire);
  return wire;
}

const isMockFriend = (id: unknown, s: MockState) => s.relationships.some((rel) => rel.id === id && rel.type === 1);

function openGroupShell({ body: { recipient_id: id } }: Req, s: MockState) {
  if (typeof id !== "string" || !isMockFriend(id, s)) return fail(403, 50007, "You can only add friends to a group DM.");
  return ok(createPrivateChannel([id], true, s));
}

function changeRecipient(r: Req, s: MockState) {
  const [channelId, userId] = r.params;
  const dm = s.privateChannels.find((c) => c.id === channelId && c.type === ChannelType.DM);
  if (dm && r.method === "PUT") {
    const ids = [...dm.recipient_ids ?? [], userId];
    if (!ids.every((id) => isMockFriend(id, s))) return fail(403, 50007, "You can only add friends to a group DM.");
    return ok(createPrivateChannel(ids, true, s), 201);
  }
  const index = s.privateChannels.findIndex((c) => c.id === channelId && c.type === ChannelType.GROUP_DM);
  if (index < 0) return notFound("Group DM");
  const channel = s.privateChannels[index];
  const ids = channel.recipient_ids ?? [];
  const user = USERS.get(userId);
  if (user == null || userId === ME.id) return notFound("User");
  const removing = r.method === "DELETE";
  if (removing) {
    if (channel.owner_id !== ME.id) return fail(403, 50013, "Missing Permissions");
    if (!ids.includes(userId)) return notFound("Recipient");
  } else {
    if (ids.includes(userId)) return noContent();
    if (ids.length >= 9) return fail(400, 30019, "This group DM is full.");
    if (!s.relationships.some((rel) => rel.id === userId && rel.type === 1)) return fail(403, 50007, "You can only add friends to a group DM.");
  }
  const updated = { ...channel, recipient_ids: removing ? ids.filter((id) => id !== userId) : [...ids, userId] };
  s.privateChannels[index] = updated;
  s.channels.set(channelId, updated);
  dispatch(removing ? "CHANNEL_RECIPIENT_REMOVE" : "CHANNEL_RECIPIENT_ADD", { channel_id: channelId, user });
  return noContent();
}

function patchChannel(r: Req, s: MockState) {
  const channel = s.channels.get(r.params[0]);
  if (channel?.type !== ChannelType.GROUP_DM) {
    return threadRoutes.find((route) => route.method === "PATCH" && route.pattern.test(r.path))?.handler(r, s) ?? notFound("Channel");
  }
  const { name, icon, owner_id } = r.body;
  const updated = { ...channel };
  if (owner_id !== undefined) {
    if (channel.owner_id !== ME.id) return fail(403, 50013, "Missing Permissions");
    if (typeof owner_id !== "string" || owner_id === ME.id || !channel.recipient_ids?.includes(owner_id)) return notFound("Recipient");
    updated.owner_id = owner_id;
  }
  if (name !== undefined) {
    if (name !== null && (typeof name !== "string" || name.length > 100)) return fail(400, 50035, "Invalid group name.");
    updated.name = name?.trim() || null;
  }
  if (icon !== undefined) {
    if (icon !== null && (typeof icon !== "string" || !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(icon))) {
      return fail(400, 50035, "Invalid group icon.");
    }
    updated.icon = saveGroupIcon(channel, icon);
  }
  s.channels.set(channel.id, updated);
  s.privateChannels[s.privateChannels.indexOf(channel)] = updated;
  dispatch("CHANNEL_UPDATE", updated);
  return ok(updated);
}

function guildSettings(r: Req, s: MockState) {
  const guildId = r.params[0] === "@me" ? null : r.params[0];
  const settings = s.guildSettings.find((x) => x.guild_id === guildId);
  if (settings == null) return notFound("Guild");
  const patch = r.body as Partial<UserGuildSettings>;
  const overrides = patch.channel_overrides;
  const previousOverrides = settings.channel_overrides;
  Object.assign(settings, patch);
  if (overrides != null) {
    const items = Array.isArray(overrides) ? overrides : Object.entries(overrides).map(([id, value]) => ({ channel_id: id, ...(value as object) }));
    const merged = new Map(previousOverrides.map((o) => [o.channel_id, o]));
    for (const item of items) merged.set(item.channel_id, { muted: false, mute_config: null, message_notifications: 3, ...merged.get(item.channel_id), ...item });
    settings.channel_overrides = [...merged.values()];
  }
  dispatch("USER_GUILD_SETTINGS_UPDATE", settings);
  return ok(settings);
}

function setPrimaryGuild({ body }: Req) {
  const { identity_guild_id: id, identity_enabled: enabled } = body;
  const guild = GUILDS.find((g) => g.id === id);
  const member = guild?.members.find((m) => m.user_id === ME.id);
  const tag = guild?.properties.profile;
  if (id === null && enabled === false) ME.primary_guild = null;
  else if (typeof id === "string" && enabled === true && guild?.properties.features.includes("GUILD_TAGS") &&
    member?.joined_at && !member.pending && tag?.tag) {
    ME.primary_guild = { identity_guild_id: id, identity_enabled: true, tag: tag.tag, badge: tag.badge ?? null };
  } else return fail(400, 50035, "Unavailable server tag");
  dispatch("USER_UPDATE", { id: ME.id, primary_guild: ME.primary_guild });
  return ok({ id: ME.id, primary_guild: ME.primary_guild });
}

const styleFields = ["display_name_font_id", "display_name_effect_id", "display_name_colors"];
const profileFields = ["bio", "pronouns", "banner", "accent_color", "theme_colors", "collectibles_sku_ids"];
const personalFields = ["avatar", "avatar_id", "avatar_description", "avatar_decoration_sku_id", ...styleFields];
const accountFields = ["global_name", "flags", "nameplate_sku_id", "typing_indicator_style", ...personalFields];
const memberFields = ["nick", "banner", "communication_disabled_until", "roles", "flags", "collectibles", ...personalFields];

function accountEmoji(id: string) {
  if (new URLSearchParams(globalThis.location?.search).has("emojiPacks")) {
    for (const pack of EMOJI_PACKS) {
      const emoji = pack.available && pack.emojis.find((e) => e.available && e.id === id);
      if (emoji) return emoji;
    }
  }
  for (const guild of GUILDS) {
    const emoji = guild.emojis.find((e) => e.id === id);
    if (!emoji || emoji.available === false || !canViewGuild(guild) || guild.properties.joined_at === null) continue;
    const member = guild.members.find((m) => m.user_id === ME.id);
    if (!member?.joined_at || member.pending || ((member.flags ?? 0) & 16)) continue;
    if (!emoji.roles?.length || emoji.roles.some((role) => member.roles.includes(role))) return emoji;
  }
}

function mapTypingStyle(patch: Req["body"]) {
  const user = getCurrentUser();
  if (!activeAccount(user?.id) || !canStyleTyping(user) || !canStyleTyping(ME)) return fail(403, 50013, "Missing Permissions");
  if (Object.keys(patch).length !== 1) return fail(400, 50035, "Invalid account fields.");
  const raw = patch.typing_indicator_style;
  if (raw === null) return;
  const style = readTypingStyle(raw);
  if (!style || !isRecord(raw) || Object.keys(raw).length !== 3 || raw.animation !== style.animation ||
    raw.typing_suggestion !== style.typing_suggestion || !Array.isArray(raw.emojis) || raw.emojis.length !== style.emojis.length ||
    raw.emojis.some((item) => !isRecord(item) || Object.keys(item).length !== 1)) {
    return fail(400, 50035, "Invalid typing indicator style.");
  }
  for (const emoji of style.emojis) if ("custom_emoji_id" in emoji) {
    const item = accountEmoji(emoji.custom_emoji_id);
    if (!item) return fail(403, 50013, "Unavailable emoji.");
    emoji.animated = item.animated === true;
  }
  patch.typing_indicator_style = style;
}

function mapNameStyle(patch: Req["body"]) {
  const { display_name_font_id: font_id, display_name_effect_id: effect_id, display_name_colors: colors } = patch;
  if (font_id === null && effect_id === null && colors === null) patch.display_name_styles = null;
  else {
    const style = { font_id, effect_id, colors };
    if (!validNameStyle(style)) return fail(400, 50035, "Invalid display name style.");
    if (ME.premium_type !== 2 || getCurrentUserId() && getCurrentUser()?.premium_type !== 2) {
      return fail(403, 50013, "Display name styles require Nitro.");
    }
    patch.display_name_styles = { ...style, colors: [...style.colors] };
  }
  for (const key of styleFields) delete patch[key];
}

function mapWearables(patch: Req["body"], s: MockState, previous: typeof ME.collectibles) {
  if ("collectibles" in patch) {
    const data = patch.collectibles;
    if (!isRecord(data) || Object.keys(data).length !== 1 || !("nameplate" in data)) return fail(400, 50035, "Invalid slot.");
    const plate = data.nameplate;
    if (plate !== null && (!isRecord(plate) || Object.keys(plate).length !== 1 || typeof plate.sku_id !== "string")) {
      return fail(400, 50035, "Invalid nameplate.");
    }
    patch.nameplate_sku_id = plate?.sku_id ?? null;
  }
  for (const [field, type] of [["avatar_decoration_sku_id", 0], ["nameplate_sku_id", 2]] as const) {
    if (!(field in patch)) continue;
    const id = patch[field];
    if (id !== null && typeof id !== "string") return fail(400, 50035, "Invalid collectible selection.");
    const item = id === null ? undefined : ownedShopItem(s.shop, id, type);
    if (id !== null && !item) return fail(403, 50013, "This offline collectible is not owned.");
    if (type === 0) patch.avatar_decoration_data = item ? { sku_id: item.sku_id, asset: shopDecorationAsset(item) } : null;
    else patch.collectibles = { ...previous, nameplate: item ? { sku_id: item.sku_id, asset: item.sku_id, label: item.label ?? "Offline collectible", palette: item.palette ?? "cobalt" } : null };
    delete patch[field];
  }
}

function mapImages(patch: Req["body"], s: MockState, target: Partial<Pick<typeof ME, "avatar" | "banner">>, userId: string, guildId?: string) {
  const description = patch.avatar_description;
  if (description !== undefined && (typeof patch.avatar !== "string" || (description !== null && typeof description !== "string"))) {
    return fail(400, 50035, "Invalid avatar description.");
  }
  delete patch.avatar_description;
  const archived = "avatar_id" in patch ? s.recentAvatars.find((entry) => entry.id === patch.avatar_id) : undefined;
  if ("avatar_id" in patch) {
    if ("avatar" in patch || !archived) return fail(400, 50035, "Invalid avatar selection.");
    patch.avatar = archived.data;
    delete patch.avatar_id;
  }
  const images = ["avatar", "banner"] as const;
  for (const field of images) {
    const data = patch[field];
    if (data === undefined) continue;
    if (userId !== ME.id) return fail(403, 50013, "Missing Permissions");
    if (data === null) continue;
    const restored = field === "avatar" && archived;
    if (typeof data !== "string" || (!restored && !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(data))) {
      return fail(400, 50035, `Invalid ${field}.`);
    }
    if ((guildId || field === "banner") && ME.premium_type !== 2) return fail(403, 50013, "This image requires Nitro.");
    if (ME.premium_type !== 1 && ME.premium_type !== 2 && animatedImage(data)) return fail(403, 50013, "Animated avatars require Nitro.");
  }
  for (const field of images) {
    const data = patch[field] as string | null | undefined;
    if (data === undefined) continue;
    const path = guildId ? `/guilds/${guildId}/users/${userId}/${field}s/` : `/${field}s/${userId}/`;
    const hash = saveImage(path, target[field], data, field === "avatar" ? archived?.storage_hash : undefined);
    patch[field] = hash;
    if (field === "avatar" && hash && data) rememberAvatar(s.recentAvatars, data, hash, description);
  }
}

function patchProfile(r: Req, s: MockState) {
  const [guildId, memberId] = r.params;
  const userId = memberId === "@me" || !guildId ? ME.id : memberId;
  const guild = guildId ? GUILDS.find((g) => g.id === guildId) : undefined;
  const target = guildId ? guild?.members.find((m) => m.user_id === userId) : ME;
  if (!target) return notFound("Member");

  const isProfile = r.path.endsWith("/profile") || r.path.endsWith("/profile/@me");
  const allowed = isProfile ? profileFields : !guildId ? accountFields : r.path.endsWith("/nick") ? ["nick"] : memberFields;
  const keys = Object.keys(r.body);
  if (keys.some((key) => !allowed.includes(key))) return fail(400, 50035, "Invalid profile field.");
  const patch = { ...r.body };
  if ("typing_indicator_style" in patch) {
    const failure = mapTypingStyle(patch);
    if (failure) return failure;
  }
  const personal = keys.some((key) => key === "collectibles" || key === "avatar_decoration_sku_id" || key === "nameplate_sku_id" || styleFields.includes(key));
  if (personal || "collectibles_sku_ids" in patch || "avatar" in patch || "avatar_id" in patch) {
    if (!activeAccount(getCurrentUserId() ?? ME.id) || guild && (memberId !== "@me" || !canViewGuild(guild) ||
        guild.properties.joined_at === null || !target.joined_at || target.pending || ((target.flags ?? 0) & 16))) {
      return fail(403, 50013, "Missing Permissions");
    }
  }
  if (personal) {
    if (keys.some((key) => !personalFields.includes(key) && !["global_name", "nick", "nameplate_sku_id", "collectibles"].includes(key))) {
      return fail(400, 50035, "Invalid identity field.");
    }
    const failure = (keys.some((key) => styleFields.includes(key)) ? mapNameStyle(patch) : undefined) ?? mapWearables(patch, s, target.collectibles);
    if (failure) return failure;
  }
  const { accent_color: accent, theme_colors: theme } = patch;
  let profileSelection: { sku_id: string; type: number }[] | undefined;
  if ("collectibles_sku_ids" in patch) {
    if (!Array.isArray(patch.collectibles_sku_ids) || !patch.collectibles_sku_ids.every((id) => typeof id === "string")) return fail(400, 50035, "Invalid profile collectible selection.");
    const previous = guildId ? s.shop.guildCollectibles.get(guildId) : s.shop.profileCollectibles;
    profileSelection = [];
    for (const id of patch.collectibles_sku_ids) {
      const item = ownedShopItem(s.shop, id, 1) ?? ownedShopItem(s.shop, id, 3) ?? previous?.find((row) => row.sku_id === id);
      if (!item || profileSelection.some((entry) => entry.type === item.type)) return fail(403, 50013, "This offline collectible is not owned.");
      profileSelection.push({ sku_id: id, type: item.type });
    }
    delete patch.collectibles_sku_ids;
  }
  if (accent !== undefined && (!isProfile || guildId || (accent !== null && !isProfileColor(accent)))) {
    return fail(400, 50035, "Invalid banner color.");
  }
  if (theme !== undefined) {
    const reset = guildId ? Array.isArray(theme) && theme.length === 2 && theme[0] === null && theme[1] === null : theme === null;
    const colors = profileThemeColors(theme);
    if (!isProfile || (!reset && !colors)) return fail(400, 50035, "Invalid profile theme.");
    if (colors && ME.premium_type !== 2) return fail(403, 50013, "Profile themes require Nitro.");
    patch.theme_colors = colors;
  }
  const failure = mapImages(patch, s, target, userId, guildId);
  if (failure) return failure;
  Object.assign(target, patch);
  if (profileSelection) {
    if (guildId) s.shop.guildCollectibles.set(guildId, profileSelection);
    else s.shop.profileCollectibles = profileSelection;
    patch.collectibles = structuredClone(profileSelection);
  }
  if (guildId) dispatch("GUILD_MEMBER_UPDATE", { ...target, guild_id: guildId, user: USERS.get(userId) });
  else dispatch("USER_UPDATE", target);
  return isProfile ? ok({ ...patch, guild_id: guildId ?? null }) : ok(target);
}

const nextVerification = new WeakMap<MockState, number>();

const clearedActivity = new WeakMap<MockState, Set<string>>();

export const peopleRoutes: Route[] = [
  { method: "GET", pattern: /^\/content-inventory\/users\/(\d+)\/outbox$/, handler: ({ params: [id] }, state) =>
    ok({ user_id: id, entries: recentActivity(id).filter((entry) => id !== ME.id || !clearedActivity.get(state)?.has(entry.id)) }) },
  { method: "DELETE", pattern: /^\/content-inventory\/users\/@me\/outbox\/entries\/id\/(\d+)\/history$/, handler: ({ params: [id] }, state) => {
    const cleared = clearedActivity.get(state) ?? new Set();
    clearedActivity.set(state, cleared.add(id));
    return noContent();
  } },
  ...backgroundRoutes,
  ...profileContentRoutes,
  ...moderationRoutes,
  ...bulkMemberRoutes,
  { method: "POST", pattern: /^\/guilds\/(\d+)\/members-search$/, handler: (req) => searchMembers(req, USERS) },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/members\/supplemental$/, handler: (req) => supplemental(req, USERS) },
  { method: "POST", pattern: /^\/auth\/verify\/resend$/, handler: (_, s) => {
    if (!ME.email || ME.verified) return fail(400, 50035, "No email awaiting verification.");
    const now = Date.now();
    if (now < (nextVerification.get(s) ?? 0)) return fail(429, 0, "Too many verification requests.");
    nextVerification.set(s, now + 60_000);
    return noContent();
  } },
  { method: "GET", pattern: /^\/voice\/regions$/, handler: () => ok([...voiceRegions]) },
  { method: "GET", pattern: /^\/channels\/(\d+)\/call$/, handler: () => ok({ ringable: true }) },
  { method: "PATCH", pattern: /^\/channels\/(\d+)\/call$/, handler: patchCallRegion },
  { method: "POST", pattern: /^\/channels\/(\d+)\/call\/ring$/, handler: ({ params: [id], body }) => {
    const { recipients = [] } = body as { recipients?: string[] };
    dispatch("CALL_UPDATE", { channel_id: id, ongoing_rings: Object.fromEntries(recipients.map((user) => [user, {}])) });
    return noContent();
  } },
  { method: "POST", pattern: /^\/channels\/(\d+)\/call\/stop-ringing$/, handler: ({ params: [id], body }, s) => {
    if (!s.rings.delete(id) && !(body as { recipients?: string[] } | null)?.recipients) return notFound("Call");
    dispatch("CALL_UPDATE", { channel_id: id, ongoing_rings: {} });
    return noContent();
  } },
  { method: "GET", pattern: /^\/users\/(\d+|@me)\/profile$/, handler: profile },
  { method: "GET", pattern: /^\/users\/(\d+)\/relationships$/, handler: (r, s) => ok(mutualFriends(r.params[0], s)) },
  { method: "PATCH", pattern: /^\/users\/@me\/profile$/, handler: patchProfile },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/profile\/(@me)$/, handler: patchProfile },
  { method: "GET", pattern: /^\/users\/(\d+|@me)$/, handler: (r) => { const user = USERS.get(r.params[0] === "@me" ? ME.id : r.params[0]); return user != null ? ok(user) : notFound("User"); } },
  { method: "PATCH", pattern: /^\/users\/@me$/, handler: patchProfile },
  { method: "GET", pattern: /^\/users\/@me\/avatars$/, handler: (_, s) => {
    if (!activeAccount(getCurrentUserId() ?? ME.id)) return fail(403, 50013, "Missing Permissions");
    return ok({ avatars: s.recentAvatars.map(({ id, storage_hash, description }) => ({ id, storage_hash, description })) });
  } },
  { method: "DELETE", pattern: /^\/users\/@me\/avatars\/(\d+)$/, handler: (r, s) => {
    if (!activeAccount(getCurrentUserId() ?? ME.id)) return fail(403, 50013, "Missing Permissions");
    const index = s.recentAvatars.findIndex((entry) => entry.id === r.params[0]);
    if (index < 0) return notFound("Avatar");
    s.recentAvatars.splice(index, 1);
    return noContent();
  } },
  { method: "PUT", pattern: /^\/users\/@me\/clan$/, handler: setPrimaryGuild },
  { method: "POST", pattern: /^\/users\/@me\/relationships$/, handler: friendRequest },
  { method: "DELETE", pattern: /^\/users\/@me\/relationships$/, handler: clearOtherRequests },
  ...["PUT", "PATCH", "DELETE"].map((method): Route => ({ method, pattern: /^\/users\/@me\/relationships\/(\d+)$/, handler: relationship })),
  ...["PUT", "DELETE"].map((method): Route => ({ method, pattern: /^\/users\/@me\/relationships\/(\d+)\/ignore$/, handler: ignore })),
  { method: "GET", pattern: /^\/users\/@me\/relationships$/, handler: (_r, s) => ok(s.relationships.map((r) => ({ ...r, user: USERS.get(r.id) }))) },
  { method: "POST", pattern: /^\/users\/@me\/channels$/, handler: openDM },
  { method: "POST", pattern: /^\/users\/@me\/channels\/group-dm-shell$/, handler: openGroupShell },
  { method: "POST", pattern: /^\/users\/@me\/channels\/bulk-leave$/, handler: leaveGroups },
  { method: "POST", pattern: /^\/channels\/(\d+)\/blocked-user-warning-dismissal$/, handler: dismissGroupWarning },
  { method: "POST", pattern: /^\/channels\/(\d+)\/(safety-warnings\/ack|safety-warning\/report-false-positive)$/, handler: safetyWarning },
  ...["PUT", "DELETE"].map((method): Route => ({ method, pattern: /^\/channels\/(\d+)\/recipients\/(\d+)$/, handler: changeRecipient })),
  { method: "PATCH", pattern: /^\/channels\/(\d+)$/, handler: patchChannel },
  { method: "PATCH", pattern: /^\/users\/@me\/guilds\/(\d+|@me)\/settings$/, handler: guildSettings },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/members\/(\d+)$/, handler: (r) => { const m = GUILDS.find((g) => g.id === r.params[0])?.members.find((m) => m.user_id === r.params[1]); return m != null ? ok({ ...m, user: USERS.get(r.params[1]) }) : notFound("Member"); } },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/members\/(@me)\/nick$/, handler: patchProfile },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/members\/(\d+|@me)$/, handler: (r, s) => {
    const fields = Object.keys(r.body);
    if (fields.length && fields.every((key) => memberFields.includes(key))) {
      return patchProfile(r, s);
    }
    return patchVoiceMember(r, s);
  } },
  { method: "PUT", pattern: /^\/users\/@me\/notes\/(\d+)$/, handler: note },
  { method: "GET", pattern: /^\/users\/@me\/notes\/(\d+)$/, handler: note },
  { method: "GET", pattern: /^\/users\/@me\/custom-themes$/, handler: (_, s) => ok({ custom_themes: s.savedTheme ? [s.savedTheme] : [] }) },
  { method: "PATCH", pattern: /^\/users\/@me\/settings$/, handler: (r, s) => { Object.assign(s.settings, r.body); return ok(s.settings); } },
  { method: "GET", pattern: /^\/users\/@me\/settings-proto\/([12])$/, handler: (r, s) => ok({ decoded: r.params[0] === "2" ? s.frecency : s.settings }) },
];
