/** A Discord ID. */
export type Snowflake = string;

/** Values of `Channel.type`. */
export declare const ChannelType: {
  readonly GUILD_TEXT: 0;
  readonly DM: 1;
  readonly GUILD_VOICE: 2;
  readonly GROUP_DM: 3;
  readonly GUILD_CATEGORY: 4;
  readonly GUILD_ANNOUNCEMENT: 5;
  readonly GUILD_STORE: 6;
  readonly ANNOUNCEMENT_THREAD: 10;
  readonly PUBLIC_THREAD: 11;
  readonly PRIVATE_THREAD: 12;
  readonly GUILD_STAGE_VOICE: 13;
  readonly GUILD_DIRECTORY: 14;
  readonly GUILD_FORUM: 15;
  readonly GUILD_MEDIA: 16;
  readonly MEDIA_THREAD: 19;
  readonly GUILD_SPACE: 20;
  readonly GUILD_APP: 21;
};
export type ChannelType = (typeof ChannelType)[keyof typeof ChannelType];

/** Values of `Relationship.type`. */
export type RelationshipType = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type PresenceStatus = "online" | "idle" | "dnd" | "offline" | "invisible";

/** The frame around an avatar. */
export interface AvatarDecorationData {
  asset: string;
  sku_id?: Snowflake;
  expires_at?: number | null;
}

/** The server tag shown beside a name. */
export interface PrimaryGuild {
  identity_guild_id: Snowflake | null;
  identity_enabled: boolean | null;
  tag: string | null;
  badge: string | null;
}

/** A user as Discord sends it. IDs are strings, because they are too large for a JavaScript number. */
export interface User {
  id: Snowflake;
  username: string;
  discriminator: string;
  global_name: string | null;
  avatar: string | null;
  avatar_decoration_data?: AvatarDecorationData | null;
  banner?: string | null;
  accent_color?: number | null;
  bot?: boolean;
  system?: boolean;
  public_flags?: number;
  flags?: number;
  premium_type?: number;
  primary_guild?: PrimaryGuild | null;
  [key: string]: unknown;
}

/** The signed-in user. */
export interface CurrentUser extends User {
  verified?: boolean;
  mfa_enabled?: boolean;
  locale?: string;
  nsfw_allowed?: boolean | null;
  bio?: string;
  pronouns?: string;
  premium?: boolean;
}

/** A user in a server. */
export interface Member {
  user?: User;
  user_id?: Snowflake;
  nick?: string | null;
  avatar?: string | null;
  banner?: string | null;
  roles: Snowflake[];
  joined_at: string | null;
  premium_since?: string | null;
  deaf?: boolean;
  mute?: boolean;
  pending?: boolean;
  flags?: number;
  communication_disabled_until?: string | null;
  avatar_decoration_data?: AvatarDecorationData | null;
  [key: string]: unknown;
}

/** Colors of a role with a gradient. */
export interface RoleColors {
  primary_color: number;
  secondary_color: number | null;
  tertiary_color: number | null;
}

/** A role of a server. */
export interface Role {
  id: Snowflake;
  name: string;
  color: number;
  colors?: RoleColors;
  hoist: boolean;
  icon?: string | null;
  unicode_emoji?: string | null;
  position: number;
  permissions: string;
  managed: boolean;
  mentionable: boolean;
  flags?: number;
  tags?: Record<string, unknown>;
  [key: string]: unknown;
}

/** A custom emoji, or a Unicode one with a null ID. */
export interface Emoji {
  id: Snowflake | null;
  name: string | null;
  roles?: Snowflake[];
  user?: User;
  require_colons?: boolean;
  managed?: boolean;
  animated?: boolean;
  available?: boolean;
  [key: string]: unknown;
}

/** A sticker of a server or a sticker pack. */
export interface Sticker {
  id: Snowflake;
  pack_id?: Snowflake;
  name: string;
  description: string | null;
  tags: string;
  type: number;
  format_type: number;
  available?: boolean;
  guild_id?: Snowflake;
  user?: User;
  user_id?: Snowflake;
  [key: string]: unknown;
}

/** A sticker in a message. */
export interface StickerItem {
  id: Snowflake;
  name: string;
  format_type: number;
}

/** A sound of a server's soundboard. */
export interface SoundboardSound {
  sound_id: Snowflake;
  guild_id: Snowflake;
  name: string;
  volume: number;
  emoji_id?: Snowflake | null;
  emoji_name?: string | null;
  available?: boolean;
  user_id?: Snowflake;
  user?: User;
}

/** What a role (type 0) or a member (type 1) may do in a channel. */
export interface PermissionOverwrite {
  id: Snowflake;
  type: 0 | 1;
  allow: string;
  deny: string;
}

/** A tag of a forum or media channel. */
export interface ForumTag {
  id: Snowflake;
  name: string;
  moderated: boolean;
  emoji_id: Snowflake | null;
  emoji_name: string | null;
}

/** The state of a thread. */
export interface ThreadMetadata {
  archived: boolean;
  auto_archive_duration: number;
  archive_timestamp: string;
  locked: boolean;
  invitable?: boolean;
  create_timestamp?: string;
}

/** The user's membership in a thread. */
export interface ThreadMember {
  id?: Snowflake;
  user_id?: Snowflake;
  join_timestamp: string;
  flags?: number;
  muted?: boolean;
  mute_config?: { selected_time_window: number; end_time: string | null } | null;
}

/** A channel, category, thread, DM or group DM. Compare `type` with `ChannelType`. */
export interface Channel {
  id: Snowflake;
  type: ChannelType;
  guild_id?: Snowflake;
  position?: number;
  permission_overwrites?: PermissionOverwrite[];
  name?: string | null;
  topic?: string | null;
  nsfw?: boolean;
  last_message_id?: Snowflake | null;
  last_pin_timestamp?: string | null;
  bitrate?: number;
  user_limit?: number;
  rate_limit_per_user?: number;
  recipients?: User[];
  recipient_ids?: Snowflake[];
  icon?: string | null;
  owner_id?: Snowflake;
  application_id?: Snowflake;
  game_id?: Snowflake | null;
  parent_id?: Snowflake | null;
  rtc_region?: string | null;
  video_quality_mode?: number;
  message_count?: number;
  member_count?: number;
  member_ids_preview?: Snowflake[];
  thread_metadata?: ThreadMetadata;
  member?: ThreadMember;
  default_auto_archive_duration?: number;
  flags?: number;
  total_message_sent?: number;
  available_tags?: ForumTag[];
  applied_tags?: Snowflake[];
  default_reaction_emoji?: { emoji_id: Snowflake | null; emoji_name: string | null } | null;
  default_thread_rate_limit_per_user?: number;
  default_sort_order?: number | null;
  default_forum_layout?: number;
  default_tag_setting?: "match_some" | "match_all";
  status?: string | null;
  voice_start_time?: number | string | null;
  is_spam?: boolean;
  is_message_request?: boolean;
  [key: string]: unknown;
}

/** Raid alerts of a server and the limits that are set because of them. */
export interface GuildIncidents {
  raid_detected_at?: string | null;
  dm_spam_detected_at?: string | null;
  invites_disabled_until?: string | null;
  dms_disabled_until?: string | null;
  lockdown_duration_hours?: number | null;
}

/** A server. */
export interface Guild {
  id: Snowflake;
  name: string;
  icon: string | null;
  splash?: string | null;
  discovery_splash?: string | null;
  banner?: string | null;
  home_header?: string | null;
  description?: string | null;
  owner_id: Snowflake;
  afk_channel_id?: Snowflake | null;
  afk_timeout?: number;
  verification_level?: number;
  verification_role_id?: Snowflake | null;
  default_message_notifications?: number;
  explicit_content_filter?: number;
  features: string[];
  mfa_level?: number;
  max_members?: number;
  system_channel_id?: Snowflake | null;
  system_channel_flags?: number;
  official_message_color?: number | null;
  profile?: { tag?: string | null; badge?: string | null } | null;
  rules_channel_id?: Snowflake | null;
  public_updates_channel_id?: Snowflake | null;
  safety_alerts_channel_id?: Snowflake | null;
  moderator_reporting?: { moderator_reporting_enabled: boolean; moderator_report_channel_id?: Snowflake | null } | null;
  incidents_data?: GuildIncidents | null;
  vanity_url_code?: string | null;
  premium_tier?: number;
  premium_subscription_count?: number;
  preferred_locale?: string;
  nsfw_level?: number;
  premium_progress_bar_enabled?: boolean;
  max_video_channel_users?: number;
  max_stage_video_channel_users?: number;
  joined_at?: string | null;
  large?: boolean;
  member_count?: number;
  unavailable?: boolean;
  roles: Role[];
  emojis: Emoji[];
  stickers?: Sticker[];
  [key: string]: unknown;
}

/** A file in a message. */
export interface Attachment {
  id: Snowflake;
  filename: string;
  title?: string;
  description?: string;
  content_type?: string;
  size: number;
  url: string;
  proxy_url: string;
  height?: number | null;
  width?: number | null;
  placeholder?: string;
  placeholder_version?: number;
  ephemeral?: boolean;
  duration_secs?: number;
  waveform?: string;
  flags?: number;
  clip_created_at?: string;
  clip_participants?: User[];
  application?: { id: Snowflake; name?: string; icon?: string | null };
  [key: string]: unknown;
}

/** Media in an embed. */
export interface EmbedMedia {
  url: string;
  proxy_url?: string;
  height?: number;
  width?: number;
  placeholder?: string;
  placeholder_version?: number;
  flags?: number;
  content_type?: string;
}

/** A card in a message. */
export interface Embed {
  type?: string;
  title?: string;
  description?: string;
  url?: string;
  timestamp?: string;
  color?: number;
  footer?: { text: string; icon_url?: string; proxy_icon_url?: string };
  image?: EmbedMedia;
  thumbnail?: EmbedMedia;
  video?: EmbedMedia;
  audio?: EmbedMedia & { description?: string };
  provider?: { name?: string; url?: string };
  author?: { name: string; url?: string; icon_url?: string; proxy_icon_url?: string };
  fields?: { name: string; value: string; inline?: boolean }[];
  components?: Component[];
  reference_id?: Snowflake;
  flags?: number;
  [key: string]: unknown;
}

/** How often a reaction was used with and without the super effect. */
export interface ReactionCountDetails {
  burst: number;
  normal: number;
}

/** A reaction and how often it was used. */
export interface Reaction {
  count: number;
  count_details: ReactionCountDetails;
  me: boolean;
  me_burst: boolean;
  emoji: Emoji;
  burst_colors: string[];
}

/** Parts of a forwarded message. */
export interface ForwardOnly {
  attachment_ids?: Snowflake[];
  embed_indices?: number[];
}

/** The message a reply (type 0) or a forward (type 1) points at. */
export interface MessageReference {
  type?: 0 | 1;
  message_id?: Snowflake;
  channel_id?: Snowflake;
  guild_id?: Snowflake;
  fail_if_not_exists?: boolean;
  forward_only?: ForwardOnly;
}

/** A part of an interactive message, such as a button or a text block. */
export interface Component {
  type: number;
  id?: number;
  custom_id?: string;
  components?: Component[];
  [key: string]: unknown;
}

/** A poll in a message. */
export interface Poll {
  question: { text?: string; emoji?: Emoji };
  answers: { answer_id: number; poll_media: { text?: string; emoji?: Emoji } }[];
  expiry: string | null;
  allow_multiselect: boolean;
  layout_type: number;
  results?: { is_finalized: boolean; answer_counts: { id: number; count: number; me_voted: boolean }[] };
}

/** The content of a forwarded message. */
export interface MessageSnapshot {
  message: Partial<Message>;
}

/** A message. */
export interface Message {
  id: Snowflake;
  channel_id: Snowflake;
  guild_id?: Snowflake;
  author: User;
  member?: Member;
  content: string;
  timestamp: string;
  edited_timestamp: string | null;
  tts: boolean;
  mention_everyone: boolean;
  mentions: (User & { member?: Member })[];
  mention_roles: Snowflake[];
  mention_channels?: { id: Snowflake; guild_id: Snowflake; type: number; name: string }[];
  attachments: Attachment[];
  embeds: Embed[];
  reactions?: Reaction[];
  nonce?: string | number;
  pinned: boolean;
  webhook_id?: Snowflake;
  type: number;
  activity?: { type: number; party_id?: string; name_override?: string; icon_override?: string };
  application?: { id?: Snowflake; name?: string; icon?: string | null; bot?: User | null; [key: string]: unknown };
  application_id?: Snowflake;
  flags?: number;
  message_reference?: MessageReference;
  referenced_message?: Message | null;
  message_snapshots?: MessageSnapshot[];
  interaction_metadata?: { user?: Pick<User, "id"> & Partial<User>; authorizing_integration_owners?: Record<string, Snowflake>; ephemerality_reason?: number; [key: string]: unknown };
  interaction?: { id: Snowflake; type: number; name: string; name_localized?: string | null; user: User };
  thread?: Channel;
  components?: Component[];
  stickers?: StickerItem[];
  sticker_items?: StickerItem[];
  position?: number;
  poll?: Poll;
  call?: { participants: Snowflake[]; ended_timestamp: string | null };
  /** Set by an extension that keeps a message after its deletion. The client then shows the message in red and without actions. */
  deleted?: boolean;
  [key: string]: unknown;
}

/** What somebody is playing, listening to or doing. */
export interface Activity {
  name: string;
  type: number;
  url?: string | null;
  created_at?: number;
  timestamps?: { start?: number; end?: number };
  application_id?: Snowflake;
  details?: string | null;
  state?: string | null;
  emoji?: Emoji | null;
  party?: { id?: string; size?: [number, number] };
  assets?: { large_image?: string; large_text?: string; small_image?: string; small_text?: string; invite_cover_image?: string };
  buttons?: string[];
  flags?: number;
  [key: string]: unknown;
}

/** Status per kind of device. */
export interface ClientStatus {
  desktop?: PresenceStatus;
  mobile?: PresenceStatus;
  web?: PresenceStatus;
  embedded?: PresenceStatus;
  vr?: PresenceStatus;
}

/** Somebody's status and activities. */
export interface Presence {
  user: Partial<User> & { id: Snowflake };
  guild_id?: Snowflake;
  status: PresenceStatus;
  activities: Activity[];
  client_status: ClientStatus;
}

/** Somebody the user is friends with or blocked, or an open friend request. */
export interface Relationship {
  id: Snowflake;
  type: RelationshipType;
  user: User;
  user_id?: Snowflake;
  nickname: string | null;
  since?: string;
  note?: string | null;
  /** Whether the user ignores this person. */
  user_ignored?: boolean;
}

/** A scheduled event of a server. */
export interface GuildScheduledEvent {
  id: Snowflake;
  guild_id: Snowflake;
  channel_id: Snowflake | null;
  name: string;
  description?: string | null;
  scheduled_start_time: string;
  scheduled_end_time: string | null;
  status: number;
  entity_type: number;
  [key: string]: unknown;
}

/** Somebody's place and state in a voice channel. */
export interface VoiceState {
  guild_id?: Snowflake;
  channel_id: Snowflake | null;
  user_id: Snowflake;
  member?: Member;
  session_id: string;
  deaf: boolean;
  mute: boolean;
  self_deaf: boolean;
  self_mute: boolean;
  self_stream?: boolean;
  discoverable?: boolean;
  self_video: boolean;
  suppress: boolean;
  request_to_speak_timestamp: string | null;
}

/** A live Stage. */
export interface StageInstance {
  id: Snowflake;
  guild_id: Snowflake;
  channel_id: Snowflake;
  topic: string;
  privacy_level: number;
  guild_scheduled_event_id?: Snowflake | null;
}

/** An event from Discord's gateway. */
export interface Dispatch<T = unknown> {
  /** Name of the event, for example "MESSAGE_CREATE". */
  t: string;
  /** Sequence number. */
  s: number;
  /** Data of the event. */
  d: T;
}
