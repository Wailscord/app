import type { ApexUnitAssignments } from "./experiments";
import type { GuildSpaceSettings } from "./guildSpace";
import type { RestrictedSchedule } from "./restrictedSchedule";
import type { TypingStyle } from "./typingStyle";

export type Snowflake = string;

export interface AvatarDecorationData {
  asset: string;
  sku_id?: Snowflake;
  expires_at?: number | null;
}

export interface PrimaryGuild {
  identity_guild_id: Snowflake | null;
  identity_enabled: boolean | null;
  tag: string | null;
  badge: string | null;
}

export interface Collectibles {
  nameplate?: { asset: string; palette: string; label: string; sku_id: Snowflake; expires_at?: number | null };
}

export interface DisplayNameStyles {
  font_id: number;
  effect_id: number;
  colors: number[];
}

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
  collectibles?: Collectibles | null;
  display_name_styles?: DisplayNameStyles | null;
  clan?: PrimaryGuild | null;
  [key: string]: unknown;
}

export interface CurrentUser extends User {
  desktop?: boolean;
  mobile?: boolean;
  typing_indicator_style?: TypingStyle | null;
  restricted_schedule?: RestrictedSchedule | null;
  email?: string | null;
  verified?: boolean;
  mfa_enabled?: boolean;
  phone?: string | null;
  locale?: string;
  nsfw_allowed?: boolean | null;
  age_verification_status?: number | null;
  store_country?: { country: string; set_at?: string | null; is_locked?: boolean } | null;
  bio?: string;
  pronouns?: string;
  purchased_flags?: number;
  premium?: boolean;
}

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
  display_name_styles?: DisplayNameStyles | null;
  collectibles?: Collectibles | null;
  [key: string]: unknown;
}

export interface RoleColors {
  primary_color: number;
  secondary_color: number | null;
  tertiary_color: number | null;
}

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

export interface StickerItem {
  id: Snowflake;
  name: string;
  format_type: number;
}

export const ChannelType = {
  GUILD_TEXT: 0,
  DM: 1,
  GUILD_VOICE: 2,
  GROUP_DM: 3,
  GUILD_CATEGORY: 4,
  GUILD_ANNOUNCEMENT: 5,
  GUILD_STORE: 6,
  ANNOUNCEMENT_THREAD: 10,
  PUBLIC_THREAD: 11,
  PRIVATE_THREAD: 12,
  GUILD_STAGE_VOICE: 13,
  GUILD_DIRECTORY: 14,
  GUILD_FORUM: 15,
  GUILD_MEDIA: 16,
  MEDIA_THREAD: 19,
  GUILD_SPACE: 20,
  GUILD_APP: 21,
} as const;
export type ChannelType = (typeof ChannelType)[keyof typeof ChannelType];

export interface PermissionOverwrite {
  id: Snowflake;
  type: 0 | 1;
  allow: string;
  deny: string;
}

export interface ForumTag {
  id: Snowflake;
  name: string;
  moderated: boolean;
  emoji_id: Snowflake | null;
  emoji_name: string | null;
}

export interface ThreadMetadata {
  archived: boolean;
  auto_archive_duration: number;
  archive_timestamp: string;
  locked: boolean;
  invitable?: boolean;
  create_timestamp?: string;
}

export interface ThreadMember {
  id?: Snowflake;
  user_id?: Snowflake;
  join_timestamp: string;
  flags?: number;
  muted?: boolean;
  mute_config?: ChannelOverride["mute_config"];
}

export interface ChannelSafetyWarning {
  id?: string;
  type: number;
  expiry?: string | null;
  dismiss_timestamp?: string | null;
  feedback_type?: number | null;
}

export interface Channel {
  id: Snowflake;
  type: ChannelType;
  guild_id?: Snowflake;
  position?: number;
  permission_overwrites?: PermissionOverwrite[];
  name?: string | null;
  topic?: string | null;
  nsfw?: boolean;
  linked_lobby?: { application_id?: Snowflake; require_application_authorization?: boolean; linked_at?: string; linked_by?: Snowflake } | null;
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
  last_non_message_activity_timestamp?: string | null;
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
  template?: string | null;
  status?: string | null;
  voice_start_time?: number | string | null;
  is_spam?: boolean;
  is_message_request?: boolean;
  is_message_request_timestamp?: string | null;
  blocked_user_warning_dismissed?: boolean;
  safety_warnings?: ChannelSafetyWarning[] | null;
  [key: string]: unknown;
}

export interface GuildIncidents {
  raid_detected_at?: string | null;
  dm_spam_detected_at?: string | null;
  invites_disabled_until?: string | null;
  dms_disabled_until?: string | null;
  lockdown_duration_hours?: number | null;
}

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
  guild_space_settings?: GuildSpaceSettings;
  profile?: { tag?: string | null; badge?: string | null } | null;
  experiments?: ApexUnitAssignments;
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
  lazy?: boolean;
  unavailable?: boolean;
  roles: Role[];
  emojis: Emoji[];
  stickers?: Sticker[];
  channels?: Channel[];
  threads?: Channel[];
  [key: string]: unknown;
}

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
  content_scan_version?: number;
  original_content_type?: string;
  [key: string]: unknown;
}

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
  content_scan_version?: number;
  flags?: number;
  [key: string]: unknown;
}

export interface ReactionCountDetails {
  burst: number;
  normal: number;
}

export interface Reaction {
  count: number;
  count_details: ReactionCountDetails;
  me: boolean;
  me_burst: boolean;
  emoji: Emoji;
  burst_colors: string[];
}

export interface ForwardOnly {
  attachment_ids?: Snowflake[];
  embed_indices?: number[];
}

export interface MessageReference {
  type?: 0 | 1;
  message_id?: Snowflake;
  channel_id?: Snowflake;
  guild_id?: Snowflake;
  fail_if_not_exists?: boolean;
  forward_only?: ForwardOnly;
}

export interface Component {
  type: number;
  id?: number;
  custom_id?: string;
  components?: Component[];
  [key: string]: unknown;
}

export interface Poll {
  question: { text?: string; emoji?: Emoji };
  answers: { answer_id: number; poll_media: { text?: string; emoji?: Emoji } }[];
  expiry: string | null;
  allow_multiselect: boolean;
  layout_type: number;
  results?: { is_finalized: boolean; answer_counts: { id: number; count: number; me_voted: boolean }[] };
}

export interface MessageSnapshot {
  message: Partial<Message>;
  moderator_report?: { reported_user_id?: Snowflake; reporting_user_id?: Snowflake };
}

export interface Message {
  id: Snowflake;
  channel_id: Snowflake;
  guild_id?: Snowflake;
  author: User;
  actor?: User;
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
  changelog_id?: Snowflake | null;
  activity?: { type: number; party_id?: string; name_override?: string; icon_override?: string };
  application?: { id?: Snowflake; name?: string; icon?: string | null; bot?: User | null; [key: string]: unknown };
  application_id?: Snowflake;
  flags?: number;
  message_reference?: MessageReference;
  referenced_message?: Message | null;
  message_snapshots?: MessageSnapshot[];
  interaction_metadata?: { user?: Pick<User, "id"> & Partial<User>; authorizing_integration_owners?: Record<string, Snowflake>; ephemerality_reason?: number; [key: string]: unknown };
  guild_space_data?: {
    whiteboard_busy?: { connected_user_count: number; sampled_user_ids: Snowflake[] };
    music?: { event?: number; track_title?: string | null; artist_name?: string | null; user_id?: Snowflake | null };
    leaderboard?: { user_id?: Snowflake | null; secondary_user_id?: Snowflake | null; event?: number; stat?: number; value?: number; secondary_value?: number | null };
  };
  activity_instance?: { id?: string } | null;
  interaction?: { id: Snowflake; type: number; name: string; name_localized?: string | null; user: User };
  thread?: Channel;
  components?: Component[];
  stickers?: StickerItem[];
  sticker_items?: StickerItem[];
  position?: number;
  role_subscription_data?: { role_subscription_listing_id?: Snowflake; tier_name?: string; total_months_subscribed?: number; is_renewal?: boolean; [key: string]: unknown };
  purchase_notification?: { type: number; guild_product_purchase?: { listing_id?: Snowflake; product_name?: string } };
  poll?: Poll;
  call?: { participants: Snowflake[]; ended_timestamp: string | null };
  [key: string]: unknown;
}

export type PresenceStatus = "online" | "idle" | "dnd" | "offline" | "invisible";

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

export interface ClientStatus {
  desktop?: PresenceStatus;
  mobile?: PresenceStatus;
  web?: PresenceStatus;
  embedded?: PresenceStatus;
  vr?: PresenceStatus;
}

export interface Presence {
  user: Partial<User> & { id: Snowflake };
  guild_id?: Snowflake;
  status: PresenceStatus;
  activities: Activity[];
  client_status: ClientStatus;
}

export const RelationshipType = {
  NONE: 0,
  FRIEND: 1,
  BLOCKED: 2,
  INCOMING_REQUEST: 3,
  OUTGOING_REQUEST: 4,
  IMPLICIT: 5,
  SUGGESTION: 6,
} as const;
export type RelationshipType = (typeof RelationshipType)[keyof typeof RelationshipType];

export interface Relationship {
  id: Snowflake;
  type: RelationshipType;
  user: User;
  user_id?: Snowflake;
  nickname: string | null;
  since?: string;
  note?: string | null;
  is_spam_request?: boolean;
  origin_application_id?: Snowflake | null;
}

export const ReadStateFlags = { LOW_IMPORTANCE: 1 << 2 } as const;

export interface ReadStateEntry {
  id: Snowflake;
  read_state_type?: number;
  last_message_id: Snowflake | number | null;
  last_pin_timestamp?: string | null;
  mention_count: number;
  last_viewed?: number;
  flags?: number;
  badge_count?: number;
  last_acked_id?: Snowflake;
}

export interface ChannelOverride {
  channel_id: Snowflake;
  muted: boolean;
  mute_config: { selected_time_window: number; end_time: string | null } | null;
  message_notifications: number;
  collapsed?: boolean;
  flags?: number;
}

export interface UserGuildSettings {
  guild_id: Snowflake | null;
  muted: boolean;
  mute_config: { selected_time_window: number; end_time: string | null } | null;
  suppress_everyone: boolean;
  suppress_roles: boolean;
  mobile_push: boolean;
  message_notifications: number;
  hide_muted_channels: boolean;
  flags: number;
  notify_highlights: number;
  mute_scheduled_events: boolean;
  channel_overrides: ChannelOverride[];
  version?: number | string;
}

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
