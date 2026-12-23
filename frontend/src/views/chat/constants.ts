import type { Component, Embed, Message } from "@/discord/types";
import type { PanelItem } from "./accessories/ComponentPanels";

export const MessageType = {
  DEFAULT: 0,
  RECIPIENT_ADD: 1,
  RECIPIENT_REMOVE: 2,
  CALL: 3,
  CHANNEL_NAME_CHANGE: 4,
  CHANNEL_ICON_CHANGE: 5,
  CHANNEL_PINNED_MESSAGE: 6,
  USER_JOIN: 7,
  GUILD_BOOST: 8,
  GUILD_BOOST_TIER_1: 9,
  GUILD_BOOST_TIER_2: 10,
  GUILD_BOOST_TIER_3: 11,
  CHANNEL_FOLLOW_ADD: 12,
  GUILD_STREAM: 13,
  GUILD_DISCOVERY_DISQUALIFIED: 14,
  GUILD_DISCOVERY_REQUALIFIED: 15,
  GUILD_DISCOVERY_GRACE_PERIOD_INITIAL_WARNING: 16,
  GUILD_DISCOVERY_GRACE_PERIOD_FINAL_WARNING: 17,
  THREAD_CREATED: 18,
  REPLY: 19,
  CHAT_INPUT_COMMAND: 20,
  THREAD_STARTER_MESSAGE: 21,
  CONTEXT_MENU_COMMAND: 23,
  AUTO_MODERATION_ACTION: 24,
  ROLE_SUBSCRIPTION_PURCHASE: 25,
  INTERACTION_PREMIUM_UPSELL: 26,
  STAGE_START: 27,
  STAGE_END: 28,
  STAGE_SPEAKER: 29,
  STAGE_RAISE_HAND: 30,
  STAGE_TOPIC: 31,
  GUILD_APPLICATION_PREMIUM_SUBSCRIPTION: 32,
  PRIVATE_CHANNEL_INTEGRATION_ADDED: 33,
  PRIVATE_CHANNEL_INTEGRATION_REMOVED: 34,
  PREMIUM_REFERRAL: 35,
  GUILD_INCIDENT_ALERT_MODE_ENABLED: 36,
  GUILD_INCIDENT_ALERT_MODE_DISABLED: 37,
  GUILD_INCIDENT_REPORT_RAID: 38,
  GUILD_INCIDENT_REPORT_FALSE_ALARM: 39,
  GUILD_GAMING_STATS_PROMPT: 42,
  PURCHASE_NOTIFICATION: 44,
  POLL_RESULT: 46,
  CHANGELOG: 47,
  NITRO_NOTIFICATION: 48,
  CHANNEL_LINKED_TO_LOBBY: 49,
  GIFTING_PROMPT: 50,
  IN_GAME_MESSAGE_NUX: 51,
  GUILD_JOIN_REQUEST_ACCEPT_NOTIFICATION: 52,
  GUILD_JOIN_REQUEST_REJECT_NOTIFICATION: 53,
  GUILD_JOIN_REQUEST_WITHDRAWN_NOTIFICATION: 54,
  REPORT_TO_MOD_DELETED_MESSAGE: 58,
  REPORT_TO_MOD_TIMEOUT_USER: 59,
  REPORT_TO_MOD_KICK_USER: 60,
  REPORT_TO_MOD_BAN_USER: 61,
  REPORT_TO_MOD_CLOSED_REPORT: 62,
  PREMIUM_GROUP_INVITE: 64,
  VOICE_SESSION: 65,
  FRIEND_REQUEST_ACCEPTED: 67,
  GUILD_SPACE_MESSAGE: 69,
} as const;

export const USER_MESSAGE_TYPES: ReadonlySet<number> = new Set([0, 19, 20, 23, MessageType.INTERACTION_PREMIUM_UPSELL, 41, 45, MessageType.CHANGELOG, 68]);
export const REPLYABLE_TYPES: ReadonlySet<number> = new Set([0, 7, 19, 20, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 45, 46, 69]);
export const FORWARDABLE_TYPES: ReadonlySet<number> = new Set([0, 19, 20, 23, 35]);
const UNDELETABLE_TYPES: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, 21, 35, 56, 57, 64, 68]);

export const MessageFlags = {
  CROSSPOSTED: 1 << 0,
  IS_CROSSPOST: 1 << 1,
  SUPPRESS_EMBEDS: 1 << 2,
  SOURCE_MESSAGE_DELETED: 1 << 3,
  URGENT: 1 << 4,
  HAS_THREAD: 1 << 5,
  EPHEMERAL: 1 << 6,
  LOADING: 1 << 7,
  FAILED_TO_MENTION_SOME_ROLES_IN_THREAD: 1 << 8,
  GUILD_FEED_HIDDEN: 1 << 9,
  SHOULD_SHOW_LINK_NOT_DISCORD_WARNING: 1 << 10,
  SUPPRESS_NOTIFICATIONS: 1 << 12,
  IS_VOICE_MESSAGE: 1 << 13,
  HAS_SNAPSHOT: 1 << 14,
  IS_COMPONENTS_V2: 1 << 15,
  SENT_BY_SOCIAL_LAYER_INTEGRATION: 1 << 16,
  HIDDEN_SUSPENDED_USER: 1 << 17,
  IS_GUILD_OFFICIAL: 1 << 19,
} as const;

export const AttachmentFlags = {
  IS_CLIP: 1 << 0,
  IS_THUMBNAIL: 1 << 1,
  IS_REMIX: 1 << 2,
  IS_SPOILER: 1 << 3,
  CONTAINS_EXPLICIT_MEDIA: 1 << 4,
  IS_ANIMATED: 1 << 5,
  CONTAINS_GORE_CONTENT: 1 << 6,
  CONTAINS_SELF_HARM_CONTENT: 1 << 7,
} as const;

export const hasFlag = (flags: number | undefined, flag: number) => ((flags ?? 0) & flag) === flag;

const warningFlags = AttachmentFlags.CONTAINS_EXPLICIT_MEDIA | AttachmentFlags.CONTAINS_GORE_CONTENT | AttachmentFlags.CONTAINS_SELF_HARM_CONTENT;
export const sensitiveMedia = (flags?: number) => ((flags ?? 0) & warningFlags) !== 0;

const internalEmbeds = new Set([
  "gift", "poll_result", "auto_moderation_message", "auto_moderation_notification", "age_verification_system_notification",
  "application_news", "post_preview", "safety_policy_notice", "safety_system_notification", "voice_channel",
]);

export function showsEmbeds(flags?: number) {
  return ((flags ?? 0) & (MessageFlags.SUPPRESS_EMBEDS | MessageFlags.IS_COMPONENTS_V2)) === 0;
}

export function displayEmbed(embed: Embed) {
  return !internalEmbeds.has(embed.type ?? "rich") && (embed.type !== "components" || Array.isArray(embed.components) && embed.components.length > 0);
}

export function previewEmbed(embed: Embed) {
  return displayEmbed(embed) && embed.type !== "components" && !sensitiveMedia(embed.flags);
}

export function richFields(embed: Embed) {
  return embed.type == null || embed.type === "rich" ? embed.fields : undefined;
}

export function isHistoryMessage(message: { flags?: number; state?: string }) {
  return message.state == null && !hasFlag(message.flags, MessageFlags.EPHEMERAL);
}

const NON_EDITABLE = MessageFlags.IS_VOICE_MESSAGE | MessageFlags.HAS_SNAPSHOT | MessageFlags.EPHEMERAL;
const GAME_COMPONENTS = MessageFlags.SENT_BY_SOCIAL_LAYER_INTEGRATION | MessageFlags.IS_COMPONENTS_V2;

export function isDeletableMessage(message: { type: number; flags?: number; state?: string }, own: boolean, manage: boolean) {
  if (message.state === "SEND_FAILED") return own;
  return (own || manage) && isHistoryMessage(message) && !UNDELETABLE_TYPES.has(message.type);
}

export function isEditableMessage(message: { type: number; flags?: number; state?: string }) {
  return message.state == null && (message.type === MessageType.DEFAULT || message.type === MessageType.REPLY) &&
    ((message.flags ?? 0) & NON_EDITABLE) === 0 && !hasFlag(message.flags, GAME_COMPONENTS);
}

export function snapshotMessage(message: Message, snapshot: Partial<Message>): Message {
  return {
    ...message,
    content: snapshot.type === MessageType.PREMIUM_REFERRAL || snapshot.type === MessageType.PREMIUM_GROUP_INVITE ? "" : snapshot.content ?? "",
    flags: snapshot.flags,
    edited_timestamp: snapshot.edited_timestamp ?? null,
    message_reference: undefined,
    referenced_message: undefined,
    components: snapshot.components,
    attachments: snapshot.attachments ?? [],
    embeds: snapshot.embeds ?? [],
    sticker_items: snapshot.sticker_items,
    soundboard_sounds: snapshot.soundboard_sounds,
    stickers: snapshot.stickers,
    poll: snapshot.poll,
    reactions: undefined,
    message_snapshots: undefined,
  };
}

export function messageText(message: Message, purpose: "copy" | "summary"): string {
  const source = message.message_reference?.type === 1 ? message.message_snapshots?.[0]?.message : message;
  if (source?.type === MessageType.PREMIUM_GROUP_INVITE || source?.type === MessageType.PREMIUM_REFERRAL) return "";
  if (!source || !hasFlag(source.flags, MessageFlags.IS_COMPONENTS_V2)) return source?.content ?? "";
  const parts: string[] = [];
  function visit(children: Component[]) {
    for (const child of children) {
      if (purpose === "summary" && child.spoiler) continue;
      switch (child.type) {
        case 10:
          if (typeof child.content === "string" && child.content) parts.push(child.content);
          break;
        case 9: case 17: case 29:
          if (child.components) visit(child.components);
          break;
        case 24:
          for (const item of (child.items as PanelItem[] | undefined) ?? []) {
            if (purpose === "copy" || !item.spoiler) visit(item.components);
          }
          break;
      }
    }
  }
  if (source.components) visit(source.components);
  return parts.join("\n");
}

export const ANNOUNCEMENT_TEXT_ID = 82744;

export function editableTextComponent(message: Message) {
  if (!hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2)) return;
  return message.components?.find((c) => c.type === 10 && (c.id == null || c.id === ANNOUNCEMENT_TEXT_ID));
}

export const isSystemMessage = (type: number) => !USER_MESSAGE_TYPES.has(type);
export const isCommandType = (type: number) => type === MessageType.CHAT_INPUT_COMMAND || type === MessageType.CONTEXT_MENU_COMMAND ||
  type === MessageType.INTERACTION_PREMIUM_UPSELL;
