import type {
  Channel,
  CurrentUser,
  Emoji,
  Guild,
  Member,
  Message,
  Presence,
  ReadStateEntry,
  Relationship,
  Role,
  Sticker,
  User,
  UserGuildSettings,
  VoiceState,
} from "@/discord/types";
import type { DesktopIdle } from "@/platform/types";
import type { ApexExperiments, ApexUnitAssignments } from "@/discord/experiments";

type Collection<T> = T[] | { op?: string; items?: T[]; writes?: T[]; deletes?: string[] } | null | undefined;

export type ChannelUnread = Pick<Channel, "id" | "last_message_id" | "last_pin_timestamp">;

export interface PassiveUpdate {
  guild_id: string;
  updated_channels?: ChannelUnread[];
  updated_members?: Member[];
  updated_voice_states?: VoiceState[];
  removed_voice_states?: string[];
}

interface GuildDelta {
  channels?: Channel[];
  deleted_channel_ids?: string[];
  roles?: Role[];
  deleted_role_ids?: string[];
  emojis?: Emoji[];
  deleted_emoji_ids?: string[];
  stickers?: Sticker[];
  deleted_sticker_ids?: string[];
}

export interface GatewayGuild {
  id: string;
  experiments?: ApexUnitAssignments;
  unavailable?: boolean;
  geo_restricted?: boolean;
  data_mode?: string;
  partial_updates?: GuildDelta;
  channel_updates?: ChannelUnread[];
  properties?: Partial<Guild> | null;
  channels?: Collection<Channel>;
  threads?: Channel[];
  roles?: Collection<Role>;
  emojis?: Collection<Emoji>;
  stickers?: Collection<Sticker>;
  voice_states?: VoiceState[];
  members?: Member[];
  presences?: Presence[];
  joined_at?: string | null;
  member_count?: number;
  large?: boolean;
  lazy?: boolean;
  premium_subscription_count?: number;
  [key: string]: unknown;
}

export interface PresenceRef extends Omit<Presence, "user"> {
  user?: Presence["user"];
  user_id?: string;
}

export interface RelationshipRef extends Omit<Relationship, "user"> {
  user?: User;
  user_id?: string;
}

export interface CallState {
  channel_id: string;
  message_id?: string | null;
  region?: string | null;
  region_updated?: boolean;
  incoming: boolean;
  ringing?: readonly string[];
  unavailable?: boolean;
}

export interface ReadyPayload {
  user: CurrentUser;
  auth?: { authenticator_types?: number[] };
  country_code?: string | null;
  experiments?: readonly (readonly [hash: number, revision: number, bucket: number, ...unknown[]])[];
  apex_experiments?: ApexExperiments;
  users?: User[];
  guilds: GatewayGuild[];
  merged_members?: Member[][];
  merged_presences?: { friends?: PresenceRef[]; guilds?: PresenceRef[][] };
  private_channels?: Channel[];
  relationships?: RelationshipRef[];
  read_state?: { entries: ReadStateEntry[]; partial?: boolean } | ReadStateEntry[];
  user_guild_settings?: { entries: UserGuildSettings[]; partial?: boolean } | UserGuildSettings[];
  notification_settings?: { flags?: number };
  sessions?: { session_id: string; status: string; activities?: unknown[]; active?: boolean; client_info?: { os?: string } }[];
  desktop_idle?: DesktopIdle;
  user_settings?: Record<string, unknown> | null;
  frecency_settings?: Record<string, unknown> | null;
  cached_messages?: Record<string, Message[]>;
  cached_call_voice_states?: VoiceState[];
  cached_calls?: CallState[];
  gateway_seq?: number;
  session_id?: string;
  [key: string]: unknown;
}

export interface ReadySupplemental {
  guilds?: { id: string; voice_states?: VoiceState[] }[];
  merged_members?: Member[][];
  merged_presences?: { friends?: PresenceRef[]; guilds?: PresenceRef[][] };
  lazy_private_channels?: Channel[];
}

export interface NormalizedGuild {
  id: string;
  unavailable: boolean;
  guild: Guild | null;
  metadata?: Partial<Guild>;
  channels: { full: boolean; items: Channel[]; deletes: string[] };
  partial: boolean;
  channelUpdates: ChannelUnread[];
  threads: Channel[];
  roles: { full: boolean; items: Role[]; deletes: string[] };
  emojis: ReturnType<typeof collection<Emoji>>;
  stickers: ReturnType<typeof collection<Sticker>>;
  members: Member[];
  presences: PresenceRef[];
  voiceStates: VoiceState[];
}

export interface NormalizedReady {
  raw: ReadyPayload;
  user: CurrentUser;
  users: Map<string, User>;
  guilds: NormalizedGuild[];
  privateChannels: Channel[];
  relationships: Relationship[];
  friendPresences: PresenceRef[];
}

function collection<T extends { id: string | null }>(c: Collection<T>) {
  if (c == null) return { full: false, items: [] as T[], deletes: [] as string[] };
  if (Array.isArray(c)) return { full: true, items: c, deletes: [] as string[] };
  if (c.op === "full_sync" || c.items != null) return { full: true, items: c.items ?? [], deletes: [] as string[] };
  return { full: false, items: c.writes ?? [], deletes: c.deletes ?? [] };
}

let lastUsers = new Map<string, User>();

export function hydrateMember(m: Member, users: Map<string, User> = lastUsers): Member {
  if (m.user != null) return m;
  const user = m.user_id != null ? users.get(m.user_id) : undefined;
  return user != null ? { ...m, user } : m;
}

export function hydrateChannel(ch: Channel, users: Map<string, User> = lastUsers): Channel {
  if (ch.recipients != null) {
    return ch.recipient_ids == null ? { ...ch, recipient_ids: ch.recipients.map((u) => u.id) } : ch;
  }
  if (ch.recipient_ids == null) return ch;
  const recipients = ch.recipient_ids.map((id) => users.get(id)).filter((u) => u != null);
  return { ...ch, recipients };
}

function legacyProperties(g: GatewayGuild): Partial<Guild> {
  const { channels, threads, members, presences, voice_states, roles, emojis, stickers, properties, channel_updates, partial_updates, ...rest } = g;
  void [channels, threads, members, presences, voice_states, roles, emojis, stickers, properties, channel_updates, partial_updates];
  return rest as Partial<Guild>;
}

function guildRecord(g: GatewayGuild, roles: Role[], emojis: Emoji[], stickers: Sticker[]): Guild | null {
  const props = g.properties ?? (g.data_mode == null ? legacyProperties(g) : null);
  if (props == null) return null;
  return {
    ...props,
    id: g.id,
    name: props.name ?? "",
    icon: props.icon ?? null,
    owner_id: props.owner_id ?? "",
    joined_at: g.joined_at === undefined ? props.joined_at : g.joined_at,
    member_count: g.member_count ?? props.member_count,
    premium_subscription_count: g.premium_subscription_count ?? props.premium_subscription_count,
    large: g.large ?? props.large,
    lazy: g.lazy ?? props.lazy,
    geo_restricted: g.geo_restricted ?? props.geo_restricted,
    roles,
    emojis,
    stickers,
    features: props.features ?? [],
  };
}

export function normalizeGuild(g: GatewayGuild, users: Map<string, User> = lastUsers): NormalizedGuild {
  if (g.unavailable === true) {
    return {
      id: g.id,
      unavailable: true,
      guild: null,
      channels: { full: false, items: [], deletes: [] },
      partial: false,
      channelUpdates: [],
      threads: [],
      roles: { full: false, items: [], deletes: [] },
      emojis: collection<Emoji>(null),
      stickers: collection<Sticker>(null),
      members: [],
      presences: [],
      voiceStates: [],
    };
  }
  const partial = g.data_mode === "partial";
  const delta = partial ? g.partial_updates : undefined;
  const channels = collection(delta ? { writes: delta.channels, deletes: delta.deleted_channel_ids } : g.channels);
  const roles = collection(delta ? { writes: delta.roles, deletes: delta.deleted_role_ids } : g.roles);
  const emojis = collection(delta ? { writes: delta.emojis, deletes: delta.deleted_emoji_ids } : g.emojis);
  const stickers = collection(delta ? { writes: delta.stickers, deletes: delta.deleted_sticker_ids } : g.stickers);
  channels.items = channels.items.map((c) => ({ ...c, guild_id: g.id }));
  const guild = guildRecord(g, roles.items, emojis.items, stickers.items);
  let metadata: Partial<Guild> | undefined;
  if (guild == null && partial) {
    metadata = {};
    if (g.joined_at !== undefined) metadata.joined_at = g.joined_at;
    if (g.member_count !== undefined) metadata.member_count = g.member_count;
    if (g.premium_subscription_count !== undefined) metadata.premium_subscription_count = g.premium_subscription_count;
    if (g.large !== undefined) metadata.large = g.large;
    if (g.lazy !== undefined) metadata.lazy = g.lazy;
    if (g.geo_restricted !== undefined) metadata.geo_restricted = g.geo_restricted;
  }
  return {
    id: g.id,
    unavailable: false,
    guild,
    metadata,
    partial,
    channelUpdates: g.channel_updates ?? [],
    channels,
    threads: (g.threads ?? []).map((c) => ({ ...c, guild_id: g.id })),
    roles,
    emojis,
    stickers,
    members: (g.members ?? []).map((m) => hydrateMember(m, users)),
    presences: g.presences ?? [],
    voiceStates: (g.voice_states ?? []).map((v) => ({ ...v, guild_id: g.id })),
  };
}

const readyCache = new WeakMap<ReadyPayload, NormalizedReady>();

export function normalizeReady(raw: ReadyPayload): NormalizedReady {
  const hit = readyCache.get(raw);
  if (hit != null) return hit;
  const users = new Map<string, User>();
  for (const u of raw.users ?? []) users.set(u.id, u);
  users.set(raw.user.id, raw.user);
  lastUsers = users;
  const guilds = raw.guilds.map((g, i) => {
    const n = normalizeGuild(g, users);
    const merged = raw.merged_members?.[i] ?? [];
    n.members = [...n.members, ...merged.map((m) => hydrateMember(m, users))];
    n.presences = [...n.presences, ...(raw.merged_presences?.guilds?.[i] ?? [])];
    return n;
  });
  const relationships = (raw.relationships ?? []).map((r) => {
    const user = r.user ?? users.get(r.user_id ?? r.id);
    return { ...r, user: user ?? ({ id: r.id, username: "", discriminator: "0", global_name: null, avatar: null } as User) };
  });
  const out: NormalizedReady = {
    raw,
    user: raw.user,
    users,
    guilds,
    privateChannels: (raw.private_channels ?? []).map((c) => hydrateChannel(c, users)),
    relationships,
    friendPresences: raw.merged_presences?.friends ?? [],
  };
  readyCache.set(raw, out);
  return out;
}

export function presenceUserId(p: PresenceRef): string | undefined {
  return p.user?.id ?? p.user_id;
}

export function entriesOf<T>(v: { entries: T[] } | T[] | undefined): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : v.entries;
}

export function isPartial(v: { partial?: boolean } | unknown[] | undefined): boolean {
  return v != null && !Array.isArray(v) && v.partial === true;
}
