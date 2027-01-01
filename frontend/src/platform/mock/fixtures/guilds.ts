import type { Channel, ChannelType, Emoji, Guild, Member, PermissionOverwrite, Role, Sticker, VoiceState } from "@/discord/types";
import type { StageInstance } from "@/stores/stage";
import { DEFAULT_EVERYONE, Permissions, STAGE_MODERATOR, stageSpeakingRestricted } from "@/utils/permissions";
import { DAY, HOUR, MINUTE, NOW, hash, iso, sf } from "../util";
import { E } from "./emoji";
import { murmurhash3 } from "@/utils/murmurhash";
import { setupLinkedGame } from "./serverLinkedGame";
import { accounts, CROWD, projectBots, U, type UserKey } from "./users";

export interface GuildFixture {
  key: string;
  id: string;
  properties: Guild;
  channels: Channel[];
  threads: Channel[];
  roles: Role[];
  emojis: Emoji[];
  stickers: Sticker[];
  members: Member[];
  voiceStates: VoiceState[];
  stages: Map<string, StageInstance & { discoverable_disabled: boolean; guild_scheduled_event_id: string | null }>;
  joinedAt: string;
  memberCount: number;
  ch: Record<string, string>;
  role: Record<string, string>;
}

interface RoleSpec {
  name: string;
  color?: number;
  colors?: [number, number | null, number | null];
  hoist?: boolean;
  emoji?: string;
  icon?: boolean;
  inPrompt?: boolean;
  permissions?: bigint;
  managed?: boolean;
  tags?: Record<string, unknown>;
  mentionable?: boolean;
}

interface ChanSpec {
  key: string;
  type: ChannelType;
  name: string;
  only?: string[];
  extra?: Partial<Channel>;
}

interface CategorySpec {
  category: string;
  key: string;
  children: ChanSpec[];
}

interface MemberSpec {
  user: UserKey;
  roles?: string[];
  nick?: string;
  extra?: Partial<Member>;
}

interface GuildSpec {
  key: string;
  n: number;
  name: string;
  owner: UserKey;
  features?: string[];
  props?: Partial<Guild>;
  roles: RoleSpec[];
  tree: (ChanSpec | CategorySpec)[];
  members: MemberSpec[];
  crowd?: boolean;
  emojis?: { name: string; animated?: boolean }[];
}

const VIEW = Permissions.VIEW_CHANNEL.toString();
const T2020 = Date.UTC(2020, 5, 1);

function buildRoles(gid: string, gms: number, specs: RoleSpec[]): Role[] {
  const everyone: Role = {
    id: gid,
    name: "@everyone",
    color: 0,
    colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
    hoist: false,
    icon: null,
    unicode_emoji: null,
    position: 0,
    permissions: DEFAULT_EVERYONE.toString(),
    managed: false,
    mentionable: false,
    flags: 0,
    tags: {},
  };
  return [
    everyone,
    ...specs.map((s, i): Role => {
      const [primary, secondary, tertiary] = s.colors ?? [s.color ?? 0, null, null];
      return {
        id: sf(gms + 1000 + i, i + 1),
        name: s.name,
        color: primary,
        colors: { primary_color: primary, secondary_color: secondary, tertiary_color: tertiary },
        hoist: s.hoist ?? false,
        icon: s.icon === true ? hash(`${gid}:${s.name}`) : null,
        unicode_emoji: s.emoji ?? null,
        position: specs.length - i,
        permissions: (s.permissions ?? 0n).toString(),
        managed: s.managed ?? false,
        mentionable: s.mentionable ?? true,
        flags: s.inPrompt ? 1 : 0,
        tags: s.tags ?? {},
      };
    }),
  ];
}

function overwrites(gid: string, only: string[] | undefined, role: Record<string, string>): PermissionOverwrite[] {
  if (only == null) return [];
  return [
    { id: gid, type: 0, allow: "0", deny: VIEW },
    ...only.map((name): PermissionOverwrite => ({ id: role[name], type: 0, allow: VIEW, deny: "0" })),
  ];
}

const VOICE_TYPES = new Set<number>([2, 13]);

function channelBase(gid: string, id: string, spec: ChanSpec, parentId: string | null, position: number, role: Record<string, string>): Channel {
  const voice = VOICE_TYPES.has(spec.type);
  const base: Channel = {
    id,
    type: spec.type,
    guild_id: gid,
    name: spec.name,
    parent_id: parentId,
    position,
    flags: 0,
    nsfw: false,
    permission_overwrites: overwrites(gid, spec.only, role),
    rate_limit_per_user: 0,
    last_message_id: null,
    icon_emoji: null,
    theme_color: null,
  };
  if (voice) Object.assign(base, { bitrate: 64000, user_limit: 0, rtc_region: null, voice_background_display: null });
  else if (spec.type !== 4) Object.assign(base, { topic: null, last_pin_timestamp: null, default_auto_archive_duration: 4320 });
  return { ...base, ...spec.extra };
}

function buildChannels(gid: string, gms: number, tree: GuildSpec["tree"], role: Record<string, string>): { channels: Channel[]; ch: Record<string, string> } {
  const channels: Channel[] = [];
  const ch: Record<string, string> = {};
  let k = 0;
  const add = (spec: ChanSpec, parent: string | null, position: number) => {
    const id = sf(gms + 2000 + k * MINUTE, 100 + k++);
    ch[spec.key] = id;
    channels.push(channelBase(gid, id, spec, parent, position, role));
  };
  tree.forEach((node, i) => {
    if (!("category" in node)) return add(node, null, i);
    const id = sf(gms + 2000 + k * MINUTE, 100 + k++);
    ch[node.key] = id;
    channels.push(channelBase(gid, id, { key: node.key, type: 4, name: node.category }, null, i, role));
    node.children.forEach((c, j) => add(c, id, j));
  });
  return { channels, ch };
}

function buildMembers(gms: number, specs: MemberSpec[], crowd: boolean, role: Record<string, string>): Member[] {
  const member = (userId: string, roles: string[], i: number, nick: string | null, extra?: Partial<Member>): Member => ({
    user_id: userId,
    nick,
    avatar: null,
    banner: null,
    roles: roles.map((r) => role[r]),
    joined_at: iso(Math.min(NOW - DAY, Math.max(gms, NOW - 400 * DAY) + i * DAY / 2 + 7 * HOUR)),
    premium_since: null,
    deaf: false,
    mute: false,
    pending: false,
    flags: 0,
    communication_disabled_until: null,
    ...extra,
  });
  const out = specs.map((s, i) => member(U[s.user].id, s.roles ?? [], i, s.nick ?? null, s.extra));
  if (crowd) CROWD.forEach((u, i) => out.push(member(u.id, i % 9 === 0 ? ["Artists"] : [], specs.length + i, null)));
  return out;
}

function makeGuild(spec: GuildSpec): GuildFixture {
  const gms = T2020 + spec.n * 53 * DAY;
  const id = sf(gms);
  const roles = buildRoles(id, gms, spec.roles);
  const role = Object.fromEntries(roles.map((r) => [r.name, r.id]));
  const { channels, ch } = buildChannels(id, gms, spec.tree, role);
  const members = buildMembers(gms, spec.members, spec.crowd === true, role);
  const firstText = channels.find((c) => c.type === 0);
  const emojis: Emoji[] = (spec.emojis ?? []).map((e, i) => ({
    id: sf(gms + 5000 + i, i),
    name: e.name,
    roles: [],
    require_colons: true,
    managed: false,
    animated: e.animated ?? false,
    available: true,
  }));
  const properties: Guild = {
    id,
    name: spec.name,
    icon: null,
    splash: null,
    discovery_splash: null,
    banner: null,
    description: null,
    owner_id: U[spec.owner].id,
    afk_channel_id: null,
    afk_timeout: 300,
    verification_level: 1,
    default_message_notifications: 1,
    explicit_content_filter: 2,
    features: spec.features ?? [],
    mfa_level: 0,
    system_channel_id: firstText?.id ?? null,
    system_channel_flags: 0,
    rules_channel_id: null,
    public_updates_channel_id: null,
    safety_alerts_channel_id: null,
    vanity_url_code: null,
    premium_tier: 0,
    premium_progress_bar_enabled: false,
    preferred_locale: "en-US",
    nsfw_level: 0,
    nsfw: false,
    max_members: 25000000,
    max_video_channel_users: 25,
    max_stage_video_channel_users: 50,
    hub_type: null,
    application_id: null,
    home_header: null,
    incidents_data: null,
    latest_onboarding_question_id: null,
    profile: null,
    theme: null,
    roles: [],
    emojis: [],
    ...spec.props,
  };
  return {
    key: spec.key,
    id,
    properties,
    channels,
    threads: [],
    roles,
    emojis,
    stickers: [],
    members,
    voiceStates: [],
    stages: new Map(),
    joinedAt: members.find((m) => m.user_id === U.me.id)?.joined_at ?? iso(gms),
    memberCount: members.length,
    ch,
    role,
  };
}

const MOD = Permissions.MANAGE_MESSAGES | Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS | Permissions.MODERATE_MEMBERS | Permissions.MANAGE_THREADS;

const options = new URLSearchParams(globalThis.location?.search);
export const restrictedMode = options.get("restricted");
export const inviteForum = ["list", "grid"].find((mode) => mode === options.get("gameInvites"));
export const spoilerMode = options.has("spoilers");
export const voiceMode = options.get("voice");
const voiceModerator = voiceMode === "moderator";
const voicePermissions = Permissions.MUTE_MEMBERS | Permissions.DEAFEN_MEMBERS | Permissions.MOVE_MEMBERS;
export const stageAgeGates = voiceMode === "stage-restricted" ? 128 : 0;
export function stageAgeAllowed() {
  return !stageSpeakingRestricted(stageAgeGates, accounts.me.age_verification_status);
}

const review = accounts.primary ? options.get("review") : null;
export const reviewMode = review === "on" || review === "denied" || review === "error" || review === "many" ? review : null;
const reviewer = reviewMode != null && reviewMode !== "denied";
const integrationAdmin = accounts.primary && options.get("integrations") === "admin";
export const officialMessages = options.has("officialMessages");
export const mockOfficialGuild = (guild: GuildFixture) => officialMessages && guild.key === "lounge" && guild.properties.features.includes("VERIFIED");
const officialManager = accounts.primary && options.get("officialMessages") === "manager";
const officialEditor = accounts.primary && options.get("officialMessages") === "editor";
const restrictedProjects = projectBots.length > 0 && options.get("conjure") === "restricted";
export const voiceAppBot = options.get("conjure") === "voice" ? projectBots[0] : undefined;
const mediaPosts = accounts.primary ? options.get("mediaPosts") : null;

const lounge = makeGuild({
  key: "lounge",
  n: 0,
  name: "Wailscord Lounge",
  owner: "nova",
  features: [
    ...(officialMessages ? ["VERIFIED"] : []),
    "COMMUNITY",
    "NEWS",
    "BANNER",
    "ANIMATED_BANNER",
    "INVITE_SPLASH",
    "VANITY_URL",
    ...(options.get("roleIcons") === "locked" ? [] : ["ROLE_ICONS"]),
    ...(options.get("roleStyles") === "locked" ? [] : ["ENHANCED_ROLE_COLORS"]),
    "GUILD_TAGS",
    "CREATOR_MONETIZABLE",
    "ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE",
    ...(mediaPosts ? ["ROLE_SUBSCRIPTIONS_ENABLED"] : []),
    "PRODUCTS_AVAILABLE_FOR_PURCHASE",
    "MEMBER_VERIFICATION_GATE_ENABLED",
    ...(reviewMode ? ["MEMBER_VERIFICATION_MANUAL_APPROVAL"] : []),
    "PREVIEW_ENABLED",
    "THREADS_ENABLED",
    "AUTO_MODERATION",
    ...(options.has("screening") && options.get("screening") !== "onboarding" ? [] :
      ["GUILD_ONBOARDING", "GUILD_ONBOARDING_EVER_ENABLED", "GUILD_ONBOARDING_HAS_PROMPTS", "GUILD_SERVER_GUIDE"]),
    "SOUNDBOARD",
  ],
  props: {
    description: "A friendly place to talk about building chat clients.",
    ...(officialMessages ? { official_message_color: 0x13baae } : {}),
    profile: { tag: "WCRD", badge: hash("lounge-server-tag") },
    banner: hash("lounge-banner"),
    vanity_url_code: "wailscord",
    premium_tier: 3,
    premium_subscription_count: 21,
    premium_progress_bar_enabled: true,
    mfa_level: 1,
  },
  roles: [
    { name: "Admin", colors: [0xff6b6b, 0x845ef7, null], hoist: true, emoji: E.shield, permissions: Permissions.ADMINISTRATOR },
    { name: "Moderator", color: 0x3498db, hoist: true, emoji: E.hammer, permissions: MOD },
    { name: "Supporter", colors: [11127295, 16759788, 16761760], hoist: true, tags: mediaPosts
      ? { subscription_listing_id: "1400000000000000077", available_for_purchase: null } : { guild_connections: null } },
    { name: "Server Booster", color: 0xf47fff, hoist: true, managed: true, tags: { premium_subscriber: null }, icon: true },
    { name: "Contributors", color: 0x2ecc71, hoist: true, tags: { guild_connections: null } },
    { name: "Pingu", color: 0, managed: true, tags: { bot_id: U.pingu.id }, mentionable: false },
    { name: "Artists", color: 0xe67e22, tags: { guild_connections: null }, inPrompt: options.has("rolePrompt") },
    { name: "Bots", color: 0x99aab5 },
    ...(reviewer ? [{ name: "Reviewer", permissions: Permissions.KICK_MEMBERS }] : []),
    ...(voiceModerator ? [{ name: "Voice Moderator", permissions: voicePermissions }] : []),
    ...(officialManager ? [{ name: "Publisher", permissions: Permissions.MANAGE_OFFICIAL_MESSAGES }] : []),
    ...(officialEditor ? [{ name: "Server Manager", permissions: Permissions.MANAGE_GUILD }] : []),
    ...(integrationAdmin ? [{ name: "Twitch Subscriber", managed: true, tags: { integration_id: "1302105372216967168" } }] : []),
    ...(restrictedProjects ? [{ name: "App Manager", permissions: Permissions.MANAGE_GUILD | Permissions.MANAGE_CHANNELS }] : []),
    ...projectBots.map((bot) => ({ name: bot.username, managed: true, hoist: true, tags: { bot_id: bot.id } })),
    ...(options.has("gameCommands") ? [{ name: "Moonvale Club", color: 0x6180db, tags: { guild_connections: null } }] : []),
  ],
  tree: [
    { key: "rules", type: 0, name: "rules", extra: { topic: "Read these before posting.", flags: 128 } },
    {
      category: "Information",
      key: "cat_info",
      children: [
        { key: "announcements", type: 5, name: "announcements", extra: { topic: "Release notes and news. Follow to get them in your server.", flags: 128 } },
        { key: "events", type: 0, name: "events" },
      ],
    },
    {
      category: "Text Channels",
      key: "cat_text",
      children: [
        {
          key: "general",
          type: 0,
          name: "general",
          extra: { topic: "General chat. Be nice, see <#RULES> and have **fun** :)", icon_emoji: { id: null, name: E.wave } },
        },
        { key: "offtopic", type: 0, name: "off-topic", extra: { rate_limit_per_user: 10 } },
        { key: "afterdark", type: 0, name: "after-dark", extra: { nsfw: true, topic: "Age-restricted channel." } },
        { key: "botspam", type: 0, name: "bot-spam" },
        { key: "staff", type: 0, name: "staff-only", only: ["Admin", "Moderator"] },
      ],
    },
    {
      category: "Community",
      key: "cat_community",
      children: [
        {
          key: "help",
          type: mediaPosts || restrictedMode === "media" ? 16 : 15,
          name: "help-forum",
          only: mediaPosts ? ["Supporter"] : undefined,
          extra: {
            topic: "Ask for help. One question per post, tag it, and mark it solved when you are done.",
            default_reaction_emoji: { emoji_id: null, emoji_name: E.thumbsup },
            default_sort_order: 0,
            default_forum_layout: restrictedMode === "grid" ? 2 : 1,
            ...(restrictedMode === "reports" && { flags: 1 << 19 }),
            ...(inviteForum && { flags: 1 << 22 }),
            ...(restrictedMode === "manage" && {
              permission_overwrites: [{ id: U.me.id, type: 1, allow: String(Permissions.MANAGE_CHANNELS | Permissions.MANAGE_THREADS), deny: "0" }],
            }),
            default_thread_rate_limit_per_user: 0,
            available_tags: [
              { id: "1300000000000000001", name: "Question", moderated: false, emoji_id: null, emoji_name: E.question },
              { id: "1300000000000000002", name: "Bug", moderated: false, emoji_id: null, emoji_name: E.bug },
              { id: "1300000000000000003", name: "Solved", moderated: true, emoji_id: null, emoji_name: E.check },
              { id: "1300000000000000004", name: "macOS", moderated: false, emoji_id: null, emoji_name: null },
            ],
          },
        },
        { key: "showcase", type: 0, name: "showcase", extra: spoilerMode ? {
          flags: 1 << 21,
          topic: "Plot details for the **winter finale**. Discuss episodes after watching.\nUse spoiler tags outside this channel.\nKeep new episodes in their own threads.\nAvoid spoilers in thread names.\nAsk a moderator if you need help.",
        } : undefined },
      ],
    },
    {
      category: "Voice Channels",
      key: "cat_voice",
      children: [
        { key: "vc_general", type: 2, name: "General", extra: {
          ...(voiceAppBot && { application_id: voiceAppBot.id }),
          user_limit: voiceMode === "full" ? 4 : 0,
          voice_start_time: (NOW - 30 * MINUTE) / 1000,
          permission_overwrites: voiceMode === "priority"
            ? [U.me, U.kai].map(({ id }) => ({ id, type: 1, allow: String(Permissions.PRIORITY_SPEAKER), deny: "0" }))
            : voiceMode === "ptt" || voiceMode === "no-sounds"
              ? [{ id: U.me.id, type: 1, allow: "0", deny: String(voiceMode === "ptt" ? Permissions.USE_VAD : Permissions.USE_SOUNDBOARD) }]
              : [],
        } },
        { key: "vc_gaming", type: 2, name: "Gaming", extra: { user_limit: 5, status: "**Co-op**: join us!", voice_start_time: (NOW - 8 * MINUTE) / 1000 } },
        { key: "stage", type: 13, name: "Town Hall", extra: {
          topic: null,
          user_limit: voiceMode === "stage-full" ? 4 : 0,
          permission_overwrites: ["stage-audience", "stage-invited", "stage-restricted", "stage-full"].includes(voiceMode ?? "")
            ? [] : [{ id: U.me.id, type: 1, allow: String(STAGE_MODERATOR), deny: "0" }],
        } },
        { key: "afk", type: 2, name: "AFK" },
      ],
    },
    {
      category: "Archive",
      key: "cat_archive",
      children: [{ key: "oldgeneral", type: 0, name: "old-general" }],
    },
  ],
  members: [
    {
      user: "me",
      roles: ["Contributors", "Server Booster", ...(mediaPosts === "member" ? ["Supporter"] : []),
        ...(reviewer ? ["Reviewer"] : []), ...(voiceModerator ? ["Voice Moderator"] : []),
        ...(officialManager ? ["Publisher"] : []),
        ...(officialEditor ? ["Server Manager"] : []),
        ...(restrictedProjects ? ["App Manager"] : integrationAdmin ? ["Admin"] : [])],
      extra: { premium_since: iso(NOW - 120 * DAY) },
    },
    { user: "nova", roles: ["Admin"], nick: "Nova (owner)" },
    { user: "milo", roles: ["Moderator", "Contributors"] },
    { user: "ada", roles: ["Moderator"] },
    { user: "juno", roles: ["Supporter"] },
    { user: "kai", roles: ["Contributors"] },
    { user: "lena", roles: ["Supporter", "Server Booster"], extra: { premium_since: iso(NOW - 40 * DAY) } },
    { user: "otto", roles: [] },
    { user: "rhea", roles: ["Artists"], nick: "rhea draws" },
    { user: "sol", roles: [] },
    { user: "taro", roles: ["Contributors"] },
    { user: "vex", roles: [], extra: { communication_disabled_until: iso(NOW + 2 * HOUR) } },
    { user: "yuki", roles: ["Artists"] },
    { user: "bram", roles: [] },
    { user: "cleo", roles: ["Supporter"] },
    { user: "gus", roles: [] },
    { user: "iris", roles: ["Contributors"] },
    { user: "pingu", roles: ["Pingu", "Bots"] },
    { user: "warden", roles: ["Bots"] },
  ],
  crowd: true,
  emojis: [{ name: "wailscord" }, { name: "partyblob", animated: true }, { name: "catjam", animated: true }, { name: "kekw" }, { name: "pepe_thumbsup" }],
});

lounge.properties.rules_channel_id = lounge.ch.rules;
lounge.properties.public_updates_channel_id = lounge.ch.staff;
lounge.properties.afk_channel_id = lounge.ch.afk;
const incident = options.get("incident");
export const failSecurityAction = incident === "error";
if (incident === "permanent") lounge.properties.features.push("INVITES_DISABLED");
if (incident === "raid" || incident === "spam" || incident === "combined" || incident === "error" || incident === "expires") {
  lounge.properties.incidents_data = {
    raid_detected_at: incident === "spam" ? null : iso(Date.now() - 10 * MINUTE),
    dm_spam_detected_at: incident === "spam" ? iso(Date.now() - 5 * MINUTE) : null,
    invites_disabled_until: incident === "combined" ? iso(Date.now() + HOUR) : incident === "expires" ? iso(Date.now() + 10_000) : null,
    dms_disabled_until: incident === "combined" ? iso(Date.now() + HOUR) : null,
    lockdown_duration_hours: incident === "combined" ? 4 : null,
  };
}
lounge.memberCount = 4231;
export const seller = options.get("seller");
if (seller) {
  const setup = ["enroll", "requirements", "review", "denied", "setup", "terms"].includes(seller);
  if (seller !== "1" && seller !== "restricted" && seller !== "locked") lounge.properties.owner_id = U.me.id;
  if (setup) lounge.properties.features = lounge.properties.features.filter((f) => !f.endsWith("_AVAILABLE_FOR_PURCHASE") &&
    f !== "ROLE_SUBSCRIPTIONS_ENABLED" && (seller === "setup" || f !== "CREATOR_MONETIZABLE"));
  else {
    if (!lounge.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) lounge.properties.features.push("ROLE_SUBSCRIPTIONS_ENABLED");
    for (const role of lounge.roles) {
      if (role.id !== lounge.role.Supporter && role.id !== lounge.role.Contributors) continue;
      role.managed = true;
      role.tags = { subscription_listing_id: role.id === lounge.role.Supporter ? "1400000000000000077" : "1400000000000000087", available_for_purchase: null };
    }
  }
  if (["readonly", "restricted", "locked"].includes(seller)) lounge.properties.features.push("CREATOR_MONETIZABLE_RESTRICTED");
  if (seller === "pending") lounge.properties.features.push("CREATOR_MONETIZABLE_PENDING_NEW_OWNER_ONBOARDING");
  if (seller === "disabled") lounge.properties.features.push("CREATOR_MONETIZABLE_DISABLED");
}
if (options.has("appChannel")) {
  const rooms = [
    ["pingu-games", U.pingu.id],
    ["unsupported", U.warden.id],
    ["unconfigured", undefined],
    ["missing-app", sf(T2020 + DAY, 710)],
  ] as const;
  for (const [i, [name, application_id]] of rooms.entries()) {
    const id = sf(T2020 + DAY, 700 + i);
    lounge.ch[name] = id;
    lounge.channels.push(channelBase(lounge.id, id, { key: name, name, type: 21, extra: { application_id } },
      lounge.ch.cat_text, 8 + i, lounge.role));
  }
}
if (projectBots.length) {
  for (const bot of projectBots) lounge.members.push({ user_id: bot.id, joined_at: iso(NOW - DAY), roles: [lounge.role[bot.username]] });
  for (const [i, name] of ["sketch-pad", "gallery"].entries()) {
    const id = sf(NOW - 12 * DAY, 601 + i);
    lounge.ch[name] = id;
    const channel = channelBase(lounge.id, id, { key: name, name, type: 21, extra: { application_id: projectBots[0].id } },
      lounge.ch.cat_text, 6 + i, lounge.role);
    if (restrictedProjects && i === 1) channel.permission_overwrites = [
      { id: U.me.id, type: 1, allow: "0", deny: String(Permissions.MANAGE_CHANNELS) },
    ];
    lounge.channels.push(channel);
  }
}
if (integrationAdmin) {
  const subscriber = lounge.role["Twitch Subscriber"];
  lounge.emojis[0].roles = [subscriber];
  for (const member of lounge.members) {
    if (member.user_id === U.otto.id || member.user_id === U.juno.id || member.user_id === U.rhea.id) member.roles.push(subscriber);
  }
  const linked = lounge.channels.find((c) => c.id === lounge.ch.oldgeneral);
  if (linked) linked.linked_lobby = { application_id: sf(Date.UTC(2025, 6, 12), 1000), linked_at: iso(NOW - 14 * DAY), linked_by: U.nova.id };
}
const general = lounge.channels.find((c) => c.id === lounge.ch.general);
if (general != null) general.topic = `General chat. Be nice, see <#${lounge.ch.rules}> and have **fun** :)`;
lounge.stickers = [
  {
    id: sf(Date.UTC(2021, 0, 1), 9),
    name: "Wave Wumpus",
    description: "Wumpus waving hello",
    tags: E.wave,
    type: 2,
    format_type: 1,
    available: true,
    guild_id: lounge.id,
  },
];

function simpleGuild(
  key: string,
  n: number,
  name: string,
  owner: UserKey,
  members: UserKey[],
  text: string[],
  voice: string[] = ["Lounge"],
): GuildFixture {
  return makeGuild({
    key,
    n,
    name,
    owner,
    roles: [
      { name: "Staff", color: 0x1abc9c, hoist: true, permissions: MOD },
      { name: "Regulars", color: 0x9b59b6, hoist: true },
    ],
    tree: [
      { category: "Text Channels", key: "cat_text", children: text.map((t) => ({ key: t.replaceAll("-", ""), type: 0, name: t })) },
      { category: "Voice Channels", key: "cat_voice", children: voice.map((v) => ({ key: `vc_${v.toLowerCase()}`, type: 2, name: v })) },
    ],
    members: members.map((u, i) => ({ user: u, roles: u === owner ? ["Staff"] : i % 3 === 0 ? ["Regulars"] : [] })),
  });
}

const pixel = simpleGuild("pixel", 1, "Pixel Garden", "rhea", ["me", "rhea", "yuki", "lena", "cleo", "iris"], ["general", "wip", "critique", "resources"]);
const lofi = simpleGuild("lofi", 2, "Lo-fi Beats", "lena", ["me", "lena", "sol", "juno", "taro"], ["general", "now-playing", "producers"], ["Listening Room"]);
const rust = simpleGuild("rust", 3, "Rustaceans", "kai", ["me", "kai", "milo", "ada", "otto", "pingu"], ["general", "help", "showcase", "jobs"]);
const speedrun = simpleGuild("speedrun", 4, "Speedrun Hub", "taro", ["me", "taro", "vex", "gus", "bram"], ["general", "routing", "pbs"], ["Race 1", "Race 2"]);
const boardgames = simpleGuild("boardgames", 5, "Board Games Night", "juno", ["me", "juno", "milo", "cleo", "sol"], ["general", "scheduling"]);
const cafe = simpleGuild("cafe", 6, "Cozy Cafe", "cleo", ["me", "cleo", "iris", "yuki", "nova"], ["general", "recipes", "pets"]);
const homelab = simpleGuild("homelab", 7, "Homelab", options.get("accountCredentials") === "removal-ready" ? "otto" : "me", ["me", "otto", "kai", "bram", "warden"], ["general", "hardware", "networking", "alerts"]);

const linkedGame = options.get("linkedGame");
if (options.get("ageGate") === "server-appeal") homelab.properties.nsfw_level = 3;
if (linkedGame) {
  homelab.properties.experiments = { assignments: [[murmurhash3("2026-09-linked-guilds"), 1]] };
  setupLinkedGame(homelab, linkedGame);
}
const welcome = options.get("serverWelcome");
const onboarding = options.get("serverOnboarding");
if (welcome || onboarding || options.has("serverInsights")) homelab.properties.features.push("COMMUNITY");
if (welcome) {
  lounge.properties.features = lounge.properties.features.filter((f) => f !== "GUILD_SERVER_GUIDE");
  if (welcome === "1" || welcome === "error") {
    for (const guild of [lounge, homelab]) guild.properties.features.push("WELCOME_SCREEN_ENABLED");
  }
}
if (onboarding) {
  for (const channel of lounge.channels) {
    if (channel.id !== lounge.ch.rules && channel.id !== lounge.ch.announcements) continue;
    channel.type = 0;
    channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(Permissions.SEND_MESSAGES) }];
  }
  if (onboarding === "connections") {
    for (const guild of [lounge, homelab]) guild.properties.experiments = {
      assignments: [...(guild.properties.experiments?.assignments ?? []), [murmurhash3("2026-12-community-account-link-onboarding"), 1]],
    };
  }
}

const verification = options.get("verification");
if (verification === "phone" || verification === "member" || verification === "claim" || verification === "email") {
  lounge.properties.verification_role_id = lounge.role.Contributors;
  lounge.properties.verification_level = verification === "phone" ? 4 : verification === "member" ? 3 : 1;
  if (verification === "member") lounge.joinedAt = iso(Date.now() - 9 * 60_000 - 50_000);
}
if (verification === "role") lounge.properties.verification_role_id = lounge.role.Moderator;

cafe.properties.features = ["COMMUNITY", "NEWS"];
cafe.properties.description = "Warm drinks and slow conversations.";

export const GUILDS: GuildFixture[] = [lounge, pixel, lofi, rust, speedrun, boardgames, cafe, homelab];
export const G = { lounge, pixel, lofi, rust, speedrun, boardgames, cafe, homelab };

function voiceState(g: GuildFixture, user: UserKey, channel: string, extra: Partial<VoiceState> = {}): VoiceState {
  return {
    guild_id: g.id,
    channel_id: g.ch[channel],
    user_id: U[user].id,
    session_id: hash(`${user}:${channel}`),
    deaf: false,
    mute: false,
    self_deaf: false,
    self_mute: false,
    self_stream: false,
    self_video: false,
    suppress: false,
    request_to_speak_timestamp: null,
    ...extra,
  };
}

lounge.voiceStates = [
  voiceState(lounge, "kai", "vc_general", { self_stream: true }),
  voiceState(lounge, "lena", "vc_general", { self_mute: true, self_stream: voiceMode === "multistream" }),
  voiceState(lounge, "milo", "vc_general", { self_mute: true, self_deaf: true }),
  voiceState(lounge, "juno", "vc_general", { self_video: true, self_stream: voiceMode === "multistream" }),
  voiceState(lounge, "taro", "vc_gaming"),
];
if (voiceMode === "spectators" || voiceMode === "multistream") {
  lounge.voiceStates.push(voiceState(lounge, "rhea", "vc_general"), voiceState(lounge, "gus", "vc_general"));
}
if (voiceMode !== "stage-empty") {
  lounge.stages.set(lounge.ch.stage, {
    id: sf(NOW - 30 * MINUTE, 3), guild_id: lounge.id, channel_id: lounge.ch.stage,
    topic: "Weekly community call", privacy_level: 2, discoverable_disabled: false, guild_scheduled_event_id: null,
  });
  lounge.voiceStates.push(
    voiceState(lounge, "nova", "stage", { self_video: voiceMode === "stage-video" }),
    voiceState(lounge, "ada", "stage", { self_stream: voiceMode === "stage-video" }),
    voiceState(lounge, "sol", "stage", { suppress: true, self_mute: true }),
    voiceState(lounge, "cleo", "stage", { suppress: true, self_mute: true, request_to_speak_timestamp: iso(NOW - 5 * MINUTE) }),
  );
}
speedrun.voiceStates = [voiceState(speedrun, "vex", "vc_race 1"), voiceState(speedrun, "gus", "vc_race 1", { self_stream: true })];
lofi.voiceStates = [voiceState(lofi, "lena", "vc_listening room"), voiceState(lofi, "sol", "vc_listening room", { self_deaf: true })];

export function loungeVoiceLaunch(mode: string | null, sessionId: string): string {
  if (mode === "stage" || mode?.startsWith("stage-")) return `/channels/${lounge.id}/${lounge.ch.stage}`;
  if (mode && ["moderator", "ptt", "sounds", "no-sounds", "quality", "securing", "speaking", "priority", "stream", "multistream", "full", "clips"].includes(mode)) {
    return `/channels/${lounge.id}/${lounge.ch.vc_general}`;
  }
  if (mode !== "joined" && mode !== "manager") return "";
  const role = lounge.roles.find((r) => r.id === lounge.role.Contributors);
  if (!role) throw new Error("Missing Lounge Contributors role");
  const grant = mode === "joined" ? Permissions.SET_VOICE_CHANNEL_STATUS : Permissions.MANAGE_CHANNELS;
  role.permissions = String(BigInt(role.permissions) | grant);
  if (mode === "joined") lounge.voiceStates.push(voiceState(lounge, "me", "vc_general", { session_id: sessionId }));
  return `/channels/${lounge.id}/${lounge.ch.general}`;
}
