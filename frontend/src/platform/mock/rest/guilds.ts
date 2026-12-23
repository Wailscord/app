import { ChannelType, type Channel, type Guild, type PermissionOverwrite, type Role } from "@/discord/types";
import { alertsChannel, communityRaidOptOut, memberListFeature, raidOptIn, reportingPilot } from "@/stores/actions/guildSafetyPolicy";
import { PRUNE_RESTRICTION } from "@/stores/actions/prunePolicy";
import { enforcedAgeRestriction, listed, manual } from "@/stores/actions/serverAccessPolicy";
import { ROLE_LIMIT, validRoleFields, verificationCandidate } from "@/stores/actions/rolePolicy";
import { DEFAULT_EVERYONE, hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { orbitApp } from "../fixtures/channelActivity";
import { DMS } from "../fixtures/dms";
import { G, GUILDS, type GuildFixture } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { saveImage } from "../media";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import { SESSION_ID } from "../session";
import { mockState, type MockState } from "../state";
import { hash, iso, sf } from "../util";
import { type Req, type Route, fail, isRecord, noContent, notFound, ok, q1 } from "./core";
import { clearEmojiImages, guildEmojiRoutes } from "./guildEmoji";
import { clearGuildSounds, guildSoundboardRoutes } from "./guildSoundboard";
import { clearStickerImages, guildStickerRoutes } from "./guildSticker";
import { clearGuildTemplate, copyLayout, guildTemplateRoutes, type GuildLayout } from "./guildTemplates";
import { discoveryPreviewRoutes } from "./gameCommunities";
import { mockInvitedEvent } from "./events";
import { rolePermission, roleRoutes } from "./roles";
import { discoveryCategories, discoveryMetadata, managedGuild } from "./serverAccess";
import { applyMockBoostPerks } from "./serverBoostPerks";
import { engagementFeatures, engagementRoutes, validateMockEngagement } from "./serverEngagement";
import { serverWelcomeRoutes } from "./serverWelcome";
import { serverInsightsRoutes } from "./serverInsights";
import { voiceRegions } from "./voiceMember";

let sequence = 0x100000;
const everyone: Role = {
  id: "0", name: "@everyone", color: 0, hoist: false, position: 0, permissions: DEFAULT_EVERYONE.toString(), managed: false, mentionable: false,
};
const defaultLayout: GuildLayout = {
  roles: [everyone], channels: [{ id: "0", name: "general", type: ChannelType.GUILD_TEXT, position: 0, topic: null, nsfw: false, flags: 0 }],
  system_channel_id: "0",
};

const communityCategories = new Map([[G.lounge.id, 5]]);
const verification = new URLSearchParams(globalThis.location?.search).get("verificationRole");
if (verification === "existing" || verification === "retired") G.lounge.properties.verification_role_id = G.lounge.role.Artists;
function verificationEnabled(id: string) {
  return id === G.lounge.id && (verification === "enabled" || verification === "existing");
}
const communities = ([
  ["stargazers", "Stargazers", "Compare telescope setups and share photos of the night sky.", 5],
  ["ink", "Ink & Paper", "A daily drawing prompt and feedback from other illustrators.", 7],
  ["arcade", "Midnight Arcade", "Retro games, high scores and weekly tournaments.", 1],
  ["loops", "Loop Station", "Make music together and trade samples.", 2],
  ["trails", "Trail Maps", "Swap hiking routes and plan weekend trips.", 3],
  ["languages", "Language Exchange", "Practice new languages in small conversation groups.", 6],
  ["orchard", "The Orchard", "Get advice on growing fruit trees in small spaces.", 6],
  ["speedrun", "Speedrun Club", "Race friends and share game routes.", 1],
  ["analog", "Analog Lab", "Build synthesizers and learn how to play them.", 2],
  ["cinema", "Cinema Club", "Film nights and screenplay reviews.", 3],
  ["repair", "Repair Café", "Réparer les appareils ensemble.", 5, "fr"],
  ["studio", "Clay Studio", "Learn to make pottery and exchange tips.", 7],
  ["atelier", "Sprachcafé", "Deutsch lernen und gemeinsam lesen.", 6, "de"],
] as const).map(([key, name, description, category, language], i) => {
  const guild = newGuild(name, Date.UTC(2021, 0, i + 1));
  guild.key = key;
  guild.memberCount = 1200 + i * 347;
  guild.properties.preferred_locale = language ?? "en-US";
  communityCategories.set(guild.id, category);
  Object.assign(guild.properties, { owner_id: U.nova.id, features: ["COMMUNITY", "DISCOVERABLE"], description, discovery_splash: hash(key), vanity_url_code: key });
  return guild;
});

const publicGuilds = [G.lounge, ...communities];

export function publicGuildByCode(code: string) {
  return publicGuilds.find((g) => g.properties.vanity_url_code === code);
}

export function publicGuild(id: string) {
  return publicGuilds.find((g) => g.id === id);
}

function preview(g: GuildFixture) {
  return { ...g.properties, approximate_member_count: g.memberCount, approximate_presence_count: Math.round(g.memberCount * 0.3) };
}

function discover(r: Req, { applications }: MockState) {
  const query = q1(r, "query")?.toLowerCase() ?? "";
  const offset = Number(q1(r, "offset") ?? 0);
  const limit = Number(q1(r, "limit") ?? 24);
  const language = q1(r, "language_code");
  const category = q1(r, "category_id") ?? q1(r, "categories");
  const lounge = discoveryMetadata(G.lounge);
  communityCategories.set(G.lounge.id, lounge.primary_category_id);
  const matches = publicGuilds.filter(({ properties: g }) => (!language || (g.preferred_locale ?? "en-US") === language)
    && (`${g.name} ${g.description ?? ""}`.toLowerCase().includes(query) ||
      g.id === G.lounge.id && lounge.keywords.some((tag) => tag.toLowerCase().includes(query))));
  const recruiting = applications.guild.features.includes("DISCOVERABLE") && (!language || language === "en-US") &&
    applications.guild.name.toLowerCase().includes(query);
  const guilds = category ? matches.filter((g) => communityCategories.get(g.id) === Number(category)) : matches;
  const school = recruiting && (!category || category === "6");
  const total = guilds.length + Number(school);
  const page: object[] = guilds.slice(offset, offset + limit).map(preview);
  if (school && offset <= guilds.length && offset + limit > guilds.length) page.push(applications.guild);
  if (!r.path.endsWith("/search")) return ok({ guilds: page, total });
  const result = { guilds: page, total_count: total };
  if (q1(r, "with_counts") !== "true") return ok(result);
  const counts = new Map([[-1, matches.length + Number(recruiting)]]);
  if (recruiting) counts.set(6, 1);
  for (const guild of matches) {
    const id = communityCategories.get(guild.id);
    if (id != null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return ok({ ...result, categories: Array.from(counts, ([id, count]) => ({ id: String(id), count })) });
}

function groupInvite(code: string, accept: boolean) {
  const state = mockState();
  const recipients = [U.ada, U.nova, U.juno, U.milo];
  const channel: Channel = code === "weekend" ? DMS.weekend : {
    id: sf(Date.UTC(2025, 6, 14), 402), type: ChannelType.GROUP_DM, name: "Sketch club", owner_id: U.ada.id,
    recipients, recipient_ids: recipients.map((user) => user.id),
  };
  if (accept && !state.channels.has(channel.id)) {
    state.privateChannels.push(channel);
    state.channels.set(channel.id, channel);
    state.messages.set(channel.id, []);
    dispatch("CHANNEL_CREATE", channel);
  }
  return ok({ code, type: 1, channel, inviter: U.ada, expires_at: null });
}

function artistInvite(code: string, accept: boolean) {
  const guild = G.lounge;
  const roles = guild.roles.filter((role) => role.id === guild.role.Artists || role.id === guild.role.Contributors);
  if (accept) {
    const member = guild.members.find((m) => m.user_id === ME.id);
    if (!member) return notFound("Member");
    member.roles = [...new Set([...member.roles, ...roles.map((role) => role.id)])];
    dispatch("GUILD_MEMBER_UPDATE", { ...member, user: ME, guild_id: guild.id });
  }
  return ok({
    code, type: 0, roles, guild: guild.properties, channel: guild.channels.find((c) => c.id === guild.ch.general),
    profile: {
      id: guild.id, name: guild.properties.name, icon_hash: guild.properties.icon, member_count: guild.memberCount, online_count: 1189,
      description: "Share work in progress, join weekly sketch sessions and meet other artists in Wailscord Lounge.",
      traits: [{ position: 0, label: "Sketch nights" }, { position: 1, label: "Feedback" }, { position: 2, label: "Community art" }],
    },
  });
}

function friendInvite(code: string, accept: boolean) {
  const user = code === "friend-self" ? U.me : code === "friend-nova" ? U.nova : code === "friend-emi" ? U.emi : undefined;
  if (!user) return fail(404, 10006, "Unknown Invite");
  const { id, username, discriminator, global_name, avatar } = user;
  const inviter = { id, username, discriminator, global_name, avatar };
  if (accept) {
    const { relationships } = mockState();
    const previous = relationships.find((entry) => entry.id === id);
    if (id === ME.id || previous?.type === 1 || previous?.type === 2 || previous?.user_ignored) return fail(403, 50013, "Missing Permissions");
    const next = { id, user_id: id, type: 1 as const, nickname: null, since: iso(Date.now()), is_spam_request: false, user_ignored: false, origin_application_id: null };
    if (previous) Object.assign(previous, next);
    else relationships.push(next);
    dispatch("RELATIONSHIP_ADD", { ...next, user: inviter });
  }
  return ok({ code, type: 2, inviter, channel: id === U.nova.id ? DMS.nova : null });
}

function voiceInvite(code: string) {
  const guild = G.lounge;
  const guest = code === "guest-voice";
  const foreign = code === "stream-foreign" || guest;
  const channel = foreign ? { id: "716805219811328199", type: 2, name: "Screening Room" }
    : guild.channels.find((c) => c.id === (code === "stream-ended" ? guild.ch.stage : guild.ch.vc_general));
  if (!channel) return notFound("Channel");
  const target = code.startsWith("stream-") ? { target_type: 1, target_user: U.kai } : {};
  return ok({ code, type: 0, ...(guest ? { flags: 1 } : {}), guild: foreign ? { id: "716803198156800199", name: guest ? "Open voice" : "Movie club", icon: null } : guild.properties,
    channel, ...target });
}

export function invite(code: string, accept = false, eventId?: string) {
  if (code === "invalid" || code === "expired" || code.trim() === "") return fail(404, 10006, "Unknown Invite");
  if (code === "banned") return fail(403, 40007, "The user is banned from this guild");
  if (code === "weekend" || code === "sketch-club") return groupInvite(code, accept);
  if (code === "artists") return artistInvite(code, accept);
  if (code.startsWith("friend-")) return friendInvite(code, accept);
  if (["voice-room", "stream-live", "stream-ended", "stream-foreign", "guest-voice"].includes(code)) return voiceInvite(code);
  if (code === "orbit-ranch" || code === "orbit-voice") {
    const guild = G.lounge;
    const channelId = code === "orbit-voice" ? guild.ch.vc_general : guild.ch.general;
    return ok({
      code, type: 0, target_type: 2, target_application: orbitApp, guild: guild.properties, inviter: U.nova,
      channel: guild.channels.find((channel) => channel.id === channelId), expires_at: null,
      approximate_member_count: guild.memberCount, approximate_presence_count: 1189,
    });
  }
  if (code === "night-school") {
    const { guild, requests, update } = mockState().applications;
    if (accept && !guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL")) return fail(403, 50001, "Applications are closed.");
    const join_request = requests.get(guild.id) ?? (accept ? update(guild.id, "STARTED") : undefined);
    return ok({
      code, type: 0, guild, join_request, inviter: U.nova, expires_at: null,
      channel: { id: "1250000000000000002", type: 0, name: "general" },
      approximate_member_count: 142, approximate_presence_count: 17,
    });
  }
  const g = GUILDS.find((g) => g.key === code || g.properties.vanity_url_code === code) ?? publicGuildByCode(code) ?? G.lounge;
  if (accept && !GUILDS.includes(g)) registerGuild(g, mockState());
  const event = eventId ? mockInvitedEvent(g.id, eventId) : undefined;
  if (eventId && !event) return fail(404, 10070, "Unknown Guild Scheduled Event");
  const channel = g.channels.find((c) => c.type === 0);
  const result = { code, type: 0, guild: { ...g.properties, features: g.properties.features, verification_level: g.properties.verification_level, nsfw: false }, channel, inviter: U.nova, approximate_member_count: g.memberCount, approximate_presence_count: Math.round(g.memberCount * 0.3), expires_at: null, profile: null,
    ...(event ? { guild_scheduled_event: event } : {}) };
  if (accept) dispatch("GUILD_CREATE", {
    id: g.id, properties: g.properties, data_mode: "full", joined_at: g.joinedAt, member_count: g.memberCount,
    channels: g.channels, threads: g.threads, roles: g.roles, emojis: g.emojis, stickers: g.stickers,
    members: g.members.slice(0, 19).map((m) => ({ ...m, user: Object.values(U).find((u) => u.id === m.user_id) })),
    voice_states: g.voiceStates, stage_instances: [...g.stages.values()],
  });
  return ok(result);
}

function presetLayout(body: Req["body"]): GuildLayout | null {
  const { channels = [], roles = [], system_channel_id } = body;
  if (!Array.isArray(channels) || !Array.isArray(roles) || roles.length > ROLE_LIMIT) return null;
  const layout: GuildLayout = { roles: [], channels: [] };
  for (const role of roles) {
    if (!isRecord(role)) return null;
    const position = layout.roles.length;
    const id = String(role.id ?? position);
    if (!validRoleFields(role) || !role.name) return null;
    layout.roles.push({
      id, name: position === 0 ? "@everyone" : role.name, position, color: role.color ?? 0,
      permissions: role.permissions ?? (position === 0 ? everyone.permissions : "0"), managed: false,
      hoist: role.hoist ?? false, mentionable: role.mentionable ?? false,
    });
  }
  if (!layout.roles.length) layout.roles.push(everyone);
  for (const channel of channels) {
    if (!isRecord(channel)) return null;
    const { name, type, parent_id, permission_overwrites = [] } = channel;
    if (typeof name !== "string" || !name.trim() || name.length > 100 || !Array.isArray(permission_overwrites) ||
        (type !== ChannelType.GUILD_TEXT && type !== ChannelType.GUILD_VOICE && type !== ChannelType.GUILD_CATEGORY)) return null;
    const overwrites: PermissionOverwrite[] = [];
    for (const entry of permission_overwrites) {
      if (!isRecord(entry) || entry.type !== 0 || typeof entry.allow !== "string" || typeof entry.deny !== "string" ||
          !/^\d+$/.test(entry.allow) || !/^\d+$/.test(entry.deny)) return null;
      overwrites.push({ id: String(entry.id), type: 0, allow: entry.allow, deny: entry.deny });
    }
    const position = layout.channels.length;
    layout.channels.push({
      id: String(channel.id ?? position), name, type, position, parent_id: parent_id == null ? null : String(parent_id),
      permission_overwrites: overwrites, topic: null, nsfw: false, flags: 0,
    });
  }
  if (!layout.channels.length) return { ...defaultLayout, roles: layout.roles };
  layout.system_channel_id = system_channel_id === undefined
    ? layout.channels.find((c) => c.type === ChannelType.GUILD_TEXT)?.id ?? null
    : system_channel_id === null ? null : String(system_channel_id);
  return layout;
}

export function newGuild(name: string, now: number, layout = defaultLayout, icon: string | null = null): GuildFixture {
  const { id, roles, channels, ...settings } = copyLayout(layout, () => sf(now, ++sequence));
  for (const channel of channels) Object.assign(channel, { guild_id: id, last_message_id: null });
  const properties: Guild = {
    ...settings, id, name, owner_id: ME.id, icon: saveImage(`/icons/${id}/`, null, icon), features: [], roles: [], emojis: [],
    description: null, rules_channel_id: null, public_updates_channel_id: null, mfa_level: 0, premium_tier: 0,
  };
  const joinedAt = iso(now);
  return {
    key: `created-${id}`, id, properties, channels, threads: [], roles, emojis: [], stickers: [],
    members: [{ user_id: ME.id, roles: [], joined_at: joinedAt, nick: null }], voiceStates: [], stages: new Map(),
    joinedAt, memberCount: 1, ch: Object.fromEntries(channels.map((c) => [c.name, c.id])),
    role: Object.fromEntries(roles.map((r) => [r.name, r.id])),
  };
}

export function registerGuild(g: GuildFixture, s: MockState) {
  s.gameCommunities.lurking.delete(g.id);
  GUILDS.push(g);
  for (const channel of [...g.channels, ...g.threads]) {
    s.channels.set(channel.id, channel);
    s.guildOf.set(channel.id, g);
    s.messages.set(channel.id, []);
  }
}

function validIcon(icon: unknown): icon is string | null {
  return icon === null || (typeof icon === "string" && /^data:image\/(png|jpeg|gif|webp|avif);base64,/.test(icon));
}

function create({ name, icon = null }: Req["body"], s: MockState, layout: GuildLayout | null) {
  if (!layout || typeof name !== "string" || name.trim().length < 2 || name.length > 100 || !validIcon(icon)) {
    return fail(400, 50035, "Invalid guild settings");
  }
  const g = newGuild(name.trim(), Date.now(), layout, icon);
  const { id, properties } = g;
  registerGuild(g, s);
  dispatch("GUILD_CREATE", { id, properties, channels: g.channels, roles: g.roles, emojis: [], members: [{ ...g.members[0], user: ME }], joined_at: g.joinedAt, member_count: 1, data_mode: "full" });
  return ok({ ...properties, channels: g.channels, roles: g.roles, members: g.members }, 201);
}

export function leaveGuild(s: MockState, id: string): void {
  const i = GUILDS.findIndex((g) => g.id === id);
  if (i !== -1) {
    clearEmojiImages(GUILDS[i].emojis);
    clearStickerImages(GUILDS[i].stickers);
    clearGuildSounds(s, id);
    clearGuildTemplate(s, id);
    saveImage(`/icons/${id}/`, GUILDS[i].properties.icon, null);
    GUILDS.splice(i, 1);
  }
  for (const [cid, g] of s.guildOf) if (g.id === id) { s.channels.delete(cid); s.guildOf.delete(cid); s.messages.delete(cid); s.readStates.delete(cid); }
  s.guildSettings = s.guildSettings.filter((g) => g.guild_id !== id);
  s.applications.requests.delete(id);
  dispatch("GUILD_DELETE", { id });
}

function createChannel(r: Req, s: MockState) {
  const g = visibleGuild(r.params[0]);
  if (g == null) return notFound("Guild");
  const { parent_id, permission_overwrites, available_tags, name, type, ...fields } = r.body;
  const parent = typeof parent_id === "string" ? s.channels.get(parent_id) : undefined;
  if (parent_id != null && (parent?.guild_id !== g.id || parent.type !== ChannelType.GUILD_CATEGORY || type === ChannelType.GUILD_CATEGORY)) {
    return fail(400, 50024, "Invalid parent");
  }
  const permissions = parent ? channelPermissions(s)(parent) : guildPermissions(g);
  if (!hasPermission(permissions, Permissions.MANAGE_CHANNELS | Permissions.VIEW_CHANNEL)) return fail(403, 50013, "Missing Permissions");
  if (typeof name !== "string" || !name.trim() || name.length > 100 || permission_overwrites != null && !Array.isArray(permission_overwrites)) {
    return fail(400, 50035, "Invalid channel");
  }
  const body: Req["body"] = { ...fields, name, type, parent_id: parent_id ?? null };
  if (permission_overwrites?.length) body.permission_overwrites = permission_overwrites;
  if (Array.isArray(available_tags)) {
    body.available_tags = available_tags.map(tag => ({
      id: sf(Date.now(), ++sequence), name: tag.name, moderated: !!tag.moderated,
      emoji_id: tag.emoji_id ?? null, emoji_name: tag.emoji_name ?? null,
    }));
  }
  if (type === ChannelType.GUILD_STORE) {
    const listing = s.gameCommerce.listings.find(({ sku }) => sku.id === fields.sku_id);
    if (!g.properties.features.includes("COMMERCE") || !listing) return fail(400, 50035, "Invalid SKU");
    body.application_id = listing.sku.application_id;
  }
  return ok(addChannel(g, s, body), 201);
}

function addChannel(g: GuildFixture, s: MockState, body: Req["body"]) {
  const parent = typeof body.parent_id === "string" ? s.channels.get(body.parent_id) : undefined;
  const inherit = body.permission_overwrites === undefined && parent?.guild_id === g.id && parent.type === ChannelType.GUILD_CATEGORY;
  const c: Channel = {
    id: sf(Date.now(), ++sequence), guild_id: g.id, type: 0, position: g.channels.length, parent_id: null,
    permission_overwrites: inherit ? parent.permission_overwrites?.map((overwrite) => ({ ...overwrite })) ?? [] : [],
    last_message_id: null, ...body,
  };
  g.channels.push(c);
  if (typeof c.name === "string") g.ch[c.name] = c.id;
  s.channels.set(c.id, c);
  s.guildOf.set(c.id, g);
  s.messages.set(c.id, []);
  dispatch("CHANNEL_CREATE", c);
  return c;
}

function setVoiceStatus({ params: [id], body: { status } }: Req, s: MockState) {
  const channel = s.channels.get(id);
  if (!channel) return notFound("Channel");
  if (channel.type !== ChannelType.GUILD_VOICE) return fail(400, 50024, "Invalid channel type");
  const guild = s.guildOf.get(id);
  if (!guild) return notFound("Channel");
  if (typeof status !== "string" || status.length > 500 || /[\r\n]/.test(status)) {
    return fail(400, 50035, "Invalid voice channel status");
  }

  const joined = guild.voiceStates.some((v) => v.user_id === ME.id && v.channel_id === id && v.session_id === SESSION_ID);
  const permissions = channelPermissions(s)(channel);
  const allowed = joined
    ? hasPermission(permissions, Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.SET_VOICE_CHANNEL_STATUS)
    : status === "" && channel.status && hasPermission(permissions, Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS)
      && hasPermission(guildPermissions(guild), Permissions.MANAGE_CHANNELS);
  if (!allowed) return fail(403, 50013, "Missing Permissions");

  channel.status = status || null;
  dispatch("VOICE_CHANNEL_STATUS_UPDATE", { guild_id: guild.id, id, status: channel.status });
  return noContent();
}

function validateDiscoveryFields(g: GuildFixture, fields: Req["body"]) {
  const community = g.properties.features.includes("COMMUNITY");
  const { owner_configured_content_level: age, discovery_splash: banner, preferred_locale: locale } = fields;
  if (age === undefined && banner === undefined && locale === undefined) return;
  if (!managedGuild(g.id)) return fail(403, 50013, "Missing Permissions");
  if (age !== undefined && ((age !== 0 && age !== 3) || enforcedAgeRestriction(g.properties) || !ME.nsfw_allowed ||
    (age === 3 && g.properties.features.includes(listed)))) return fail(400, 50035, "Invalid content level");
  if (locale !== undefined && !community || banner !== undefined && !community) {
    return fail(403, 50013, "Not eligible for Discovery");
  }
  if (locale !== undefined && (typeof locale !== "string" || !/^[a-z]{2}(?:-[A-Z0-9]{2,3})?$/.test(locale))) return fail(400, 50035, "Invalid locale");
  if (banner !== undefined && !validIcon(banner)) return fail(400, 50035, "Invalid banner");
}

function validateSafetyFields(g: GuildFixture, state: MockState, fields: Req["body"], reporting: unknown) {
  const community = g.properties.features.includes("COMMUNITY");
  const { verification_level: level, explicit_content_filter: filter, safety_alerts_channel_id: channelId } = fields;
  if ([fields.verification_role_id, fields.features, level, filter, channelId, reporting].some((value) => value !== undefined) &&
    (!visibleGuild(g.id) || !hasPermission(guildPermissions(g), Permissions.MANAGE_GUILD))) return fail(403, 50013, "Missing Permissions");
  if (level !== undefined && (typeof level !== "number" || !Number.isInteger(level) || level < (community ? 1 : 0) || level > 4)) return fail(400, 50035, "Invalid verification level");
  if (filter !== undefined && (typeof filter !== "number" || !Number.isInteger(filter) || filter < (community ? 2 : 0) || filter > 2)) return fail(400, 50035, "Invalid filter");
  if (channelId !== undefined) {
    const channel = typeof channelId === "string" ? state.channels.get(channelId) : undefined;
    if (!channel || channel.guild_id !== g.id || channel.type !== ChannelType.GUILD_TEXT ||
      !hasPermission(channelPermissions(state)(channel), Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES)) return fail(400, 50035, "Invalid channel");
  }
  if (reporting !== undefined && (!g.properties.features.includes(reportingPilot) || typeof reporting !== "boolean")) return fail(403, 50013, "Missing Permissions");
  if (fields.verification_role_id !== undefined) {
    const id = fields.verification_role_id;
    if (id !== null && (!verificationEnabled(g.id) || !g.roles.some((role) => role.id === id && verificationCandidate(g.id, role)))) {
      return fail(400, 50035, "Invalid verification role");
    }
  }
}

function validateCommunityChannels(g: GuildFixture, state: MockState, fields: Req["body"], enabling: boolean) {
  if (fields.rules_channel_id === undefined && fields.public_updates_channel_id === undefined) return;
  if (!managedGuild(g.id) || fields.public_updates_channel_id !== undefined && !hasPermission(guildPermissions(g), Permissions.ADMINISTRATOR)) {
    return fail(403, 50013, "Missing Permissions");
  }
  for (const id of [fields.rules_channel_id, fields.public_updates_channel_id]) {
    if (id == null || enabling && id === "1") continue;
    const channel = typeof id === "string" ? state.channels.get(id) : undefined;
    if (!channel || channel.guild_id !== g.id || channel.type !== ChannelType.GUILD_TEXT ||
      !hasPermission(channelPermissions(state)(channel), Permissions.VIEW_CHANNEL)) return fail(400, 50035, "Invalid channel");
  }
}

function validateFeatures(g: GuildFixture, fields: Req["body"], enabling: boolean) {
  if (fields.features === undefined) return;
  const current = g.properties.features, next = fields.features;
  const community = current.includes("COMMUNITY");
  const allowed = community ? [communityRaidOptOut] : [raidOptIn, memberListFeature];
  if (!Array.isArray(next) || new Set(next).size !== next.length) return fail(400, 50035, "Invalid server features");
  if (current.includes(PRUNE_RESTRICTION) !== next.includes(PRUNE_RESTRICTION) && g.properties.owner_id !== ME.id) {
    return fail(403, 50013, "Missing Permissions");
  }
  if (current.includes(listed) !== next.includes(listed)) {
    if (!community || !managedGuild(g.id) || !hasPermission(guildPermissions(g), Permissions.ADMINISTRATOR)) return fail(403, 50013, "Missing Permissions");
    const metadata = discoveryMetadata(g);
    if (next.includes(listed) && (!current.includes("VERIFIED") || current.includes(manual) || enforcedAgeRestriction(g.properties) ||
      (fields.owner_configured_content_level ?? g.properties.owner_configured_content_level) === 3 || !metadata.primary_category_id || !metadata.keywords.length ||
      !(typeof fields.description === "string" ? fields.description : g.properties.description)?.trim())) return fail(400, 50035, "Not eligible for Discovery");
  }
  allowed.push(PRUNE_RESTRICTION, listed, ...engagementFeatures(g));
  if (community !== next.includes("COMMUNITY")) {
    if (!hasPermission(guildPermissions(g), Permissions.ADMINISTRATOR)) return fail(403, 50013, "Missing Permissions");
    if (enabling) {
      if (!Number(fields.verification_level ?? g.properties.verification_level) || (fields.explicit_content_filter ?? g.properties.explicit_content_filter) !== 2 ||
        (fields.default_message_notifications ?? g.properties.default_message_notifications) !== 1) return fail(400, 50035, "Missing safety settings");
    } else {
      if (next.includes(listed) || next.includes("PREVIEW_ENABLED") || fields.rules_channel_id !== null || fields.public_updates_channel_id !== null) {
        return fail(400, 50035, "Invalid Community settings");
      }
      allowed.push("PREVIEW_ENABLED");
    }
    allowed.push("COMMUNITY");
  }
  if (next.some((f) => !allowed.includes(f) && !current.includes(f)) || current.some((f) => !allowed.includes(f) && !next.includes(f))) {
    return fail(400, 50035, "Invalid server features");
  }
  const alertFlag = community ? communityRaidOptOut : raidOptIn;
  if (current.includes(alertFlag) !== next.includes(alertFlag) && next.includes(alertFlag) !== community && !alertsChannel(g.properties)) {
    return fail(400, 50035, "Missing safety channel");
  }
}

function validateHomeHeader(g: GuildFixture, header: unknown) {
  if (header === undefined) return;
  const { features } = g.properties;
  if (!managedGuild(g.id) || !features.includes("COMMUNITY") || !features.includes("BANNER") || !hasPermission(guildPermissions(g), Permissions.MANAGE_ROLES)) {
    return fail(403, 50013, "Missing permissions");
  }
  if (header !== null && (typeof header !== "string" || !header.startsWith("data:image/png;base64,") || !validIcon(header))) {
    return fail(400, 50035, "Invalid guide header");
  }
}

function updateGuild(r: Req, state: MockState) {
  const g = GUILDS.find((g) => g.id === r.params[0]);
  if (g == null) return notFound("Guild");
  const { icon, moderator_reporting_enabled: reporting, ...fields } = r.body;
  if (fields.vanity_url_code !== undefined) return fail(400, 50035, "Use the vanity URL endpoint");
  const { discovery_splash: banner, home_header: header } = fields;
  const enabling = !g.properties.features.includes("COMMUNITY") && Array.isArray(fields.features) && fields.features.includes("COMMUNITY");
  const invalid = validateMockEngagement(g, state, fields) ?? validateDiscoveryFields(g, fields) ?? validateSafetyFields(g, state, fields, reporting) ??
    validateCommunityChannels(g, state, fields, enabling) ?? validateFeatures(g, fields, enabling) ?? validateHomeHeader(g, header);
  if (invalid) return invalid;
  if (reporting !== undefined) {
    fields.moderator_reporting = { moderator_report_channel_id: g.properties.public_updates_channel_id, ...g.properties.moderator_reporting, moderator_reporting_enabled: reporting };
  }
  if (icon !== undefined && !validIcon(icon)) return fail(400, 50035, "Invalid guild icon");
  if (fields.banner !== undefined || fields.splash !== undefined || fields.premium_progress_bar_enabled !== undefined) {
    const failure = applyMockBoostPerks(g, fields);
    if (failure) return failure;
  }
  if (icon !== undefined) {
    g.properties.icon = saveImage(`/icons/${g.id}/`, g.properties.icon, icon);
  }
  if (banner === null || typeof banner === "string") fields.discovery_splash = saveImage(`/discovery-splashes/${g.id}/`, g.properties.discovery_splash ?? null, banner);
  if (header === null || typeof header === "string") fields.home_header = saveImage(`/home-headers/${g.id}/`, g.properties.home_header, header);
  if (enabling && fields.rules_channel_id === "1") fields.rules_channel_id = addChannel(g, state, { name: "rules" }).id;
  if (enabling && fields.public_updates_channel_id === "1") {
    fields.public_updates_channel_id = addChannel(g, state, { name: "moderator-only", permission_overwrites: [
      { id: g.id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) },
    ] }).id;
  }
  Object.assign(g.properties, fields);
  const updated = { ...g.properties, roles: g.roles, emojis: g.emojis, stickers: g.stickers };
  dispatch("GUILD_UPDATE", updated);
  return ok(updated);
}

export const guildRoutes: Route[] = [
  ...serverWelcomeRoutes,
  ...serverInsightsRoutes,
  ...engagementRoutes,
  { method: "GET", pattern: /^\/guilds\/(\d+)\/config-gates$/, handler: ({ params: [id] }) => {
    const guild = visibleGuild(id);
    if (!guild || (!rolePermission(guild) && !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD))) return fail(403, 50013, "Missing Permissions");
    return ok({ application_identity_linked_roles_enabled: !!G.lounge.role["Moonvale Club"] && id === G.lounge.id,
      guild_verification_role_enabled: verificationEnabled(id) });
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/regions$/, handler: ({ params: [id] }) => visibleGuild(id) ? ok([
    ...voiceRegions,
    { id: "amsterdam", name: "Amsterdam", deprecated: true }, { id: "test", name: "Test", hidden: true },
  ]) : notFound("Guild") },
  { method: "GET", pattern: /^\/guilds\/(\d+)$/, handler: (req) => {
    const guild = visibleGuild(req.params[0]);
    return guild ? ok({ ...guild.properties, roles: guild.roles, emojis: guild.emojis, stickers: guild.stickers }) : fail(403, 50001, "Missing Access");
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/discovery-requirements$/, handler: ({ params: [id] }) => {
    const guild = visibleGuild(id);
    if (!guild?.properties.features.includes("COMMUNITY") || !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD)) {
      return fail(403, 50013, "Missing Permissions");
    }
    const pending = guild.memberCount < 200;
    return ok({ guild_id: id, sufficient: false, safe_environment: true, healthy: false, engagement_healthy: false,
      retention_healthy: false, size: guild.memberCount >= 1000, minimum_size: 1000, minimum_age: 56,
      age: true, protected: guild.properties.mfa_level === 1, nsfw_properties: {}, health_score_pending: pending,
      health_score: pending ? null : { avg_nonnew_participators: 33, avg_nonnew_communicators: 8, perc_ret_w1_intentful: 0.06 } });
  } },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/mfa$/, handler: ({ params: [id], body: { level } }) => {
    const guild = visibleGuild(id);
    if (!guild || guild.properties.owner_id !== ME.id || !ME.mfa_enabled || !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD)) {
      return fail(403, 50013, "Missing Permissions");
    }
    if ((level !== 0 && level !== 1) || (!level && guild.properties.features.includes("DISCOVERABLE"))) return fail(400, 50035, "Invalid level");
    guild.properties.mfa_level = level;
    dispatch("GUILD_UPDATE", { id, mfa_level: level });
    return ok({ level });
  } },
  ...roleRoutes,
  ...guildEmojiRoutes,
  ...guildStickerRoutes,
  ...guildSoundboardRoutes,
  ...guildTemplateRoutes(create),
  ...discoveryPreviewRoutes(publicGuilds),
  { method: "GET", pattern: /^\/discovery\/categories$/, handler: () => ok(discoveryCategories.map((c) => ({ ...c, is_primary: true }))) },
  { method: "GET", pattern: /^\/discoverable-guilds(?:\/search)?$/, handler: discover },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/preview$/, handler: (r) => {
    const guild = publicGuild(r.params[0]);
    return guild ? ok(preview(guild)) : notFound("Guild");
  } },
  { method: "GET", pattern: /^\/invites\/([^/]+)$/, handler: (r) => invite(decodeURIComponent(r.params[0]), false, q1(r, "guild_scheduled_event_id")) },
  { method: "POST", pattern: /^\/invites\/([^/]+)$/, handler: (r) => invite(decodeURIComponent(r.params[0]), true) },
  { method: "POST", pattern: /^\/guilds$/, handler: ({ body }, s) => create(body, s, presetLayout(body)) },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/channels$/, handler: createChannel },
  { method: "PUT", pattern: /^\/channels\/(\d+)\/voice-status$/, handler: setVoiceStatus },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/channels$/, handler: (r) => ok(GUILDS.find((g) => g.id === r.params[0])?.channels ?? []) },
  { method: "DELETE", pattern: /^\/users\/@me\/guilds\/(\d+)$/, handler: (r, s) => { leaveGuild(s, r.params[0]); return noContent(); } },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/delete$/, handler: ({ params: [id] }, state) => {
    const guild = managedGuild(id);
    if (!guild || guild.properties.owner_id !== ME.id || guild.properties.mfa_level && !ME.mfa_enabled) return fail(403, 50013, "Missing Permissions");
    leaveGuild(state, id);
    return noContent();
  } },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)$/, handler: (r, s) => { leaveGuild(s, r.params[0]); return noContent(); } },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/pincode$/, handler: () => noContent() },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)$/, handler: updateGuild },
];
