import { timestampFromId } from "@/utils/snowflake";
import { MessageType } from "@/views/chat/constants";
import type { Guild, Message, StickerItem } from "./types";

const SUPPRESS_JOIN_NOTIFICATION_REPLIES = 1 << 3;
const SUPPRESS_ROLE_SUBSCRIPTION_PURCHASE_NOTIFICATION_REPLIES = 1 << 5;

export const WELCOME_STICKERS: readonly StickerItem[] = [
  { id: "749054660769218631", format_type: 3, name: "Wave" },
  { id: "751606379340365864", format_type: 3, name: "Wave" },
  { id: "754108890559283200", format_type: 3, name: "Wave" },
  { id: "781291131828699156", format_type: 2, name: "Wave" },
  { id: "816087792291282944", format_type: 3, name: "Sup" },
  { id: "819128604311027752", format_type: 3, name: "Scream" },
];

export const ROLE_SUBSCRIPTION_STICKERS: readonly StickerItem[] = [
  { id: "781323471249604648", format_type: 2, name: "Surprise" },
  { id: "781324642736144424", format_type: 2, name: "Affection" },
  { id: "781323769960202280", format_type: 2, name: "OMG" },
  { id: "781324722394103808", format_type: 2, name: "Cheer" },
  { id: "813951723822645278", format_type: 2, name: "Nice" },
];

const SUBSCRIPTION_GREETING_LABELS = ["b6wEe6", "i8o9hX"] as const;
const SUBSCRIPTION_RENEWAL_LABELS = ["vqnToc", "9yh+dM"] as const;

function greetingAsset<T>(assets: readonly T[], userId: string, messageId: string): T {
  return assets[(timestampFromId(userId) + timestampFromId(messageId)) % assets.length];
}

export const greetingStickers = (message: Message) =>
  message.type === MessageType.ROLE_SUBSCRIPTION_PURCHASE ? ROLE_SUBSCRIPTION_STICKERS : WELCOME_STICKERS;

export function greetingSticker(message: Message, userId: string): StickerItem {
  return greetingAsset(greetingStickers(message), userId, message.id);
}

export function greetingLabel(message: Message, userId: string) {
  if (message.type !== MessageType.ROLE_SUBSCRIPTION_PURCHASE) return "7Tj6HT";
  return greetingAsset(message.role_subscription_data?.is_renewal ? SUBSCRIPTION_RENEWAL_LABELS : SUBSCRIPTION_GREETING_LABELS, userId, message.id);
}

export function isGreetingMessage(message: Message, guild: Guild): boolean {
  const suppression = message.type === MessageType.USER_JOIN ? SUPPRESS_JOIN_NOTIFICATION_REPLIES :
    message.type === MessageType.ROLE_SUBSCRIPTION_PURCHASE && message.role_subscription_data != null ? SUPPRESS_ROLE_SUBSCRIPTION_PURCHASE_NOTIFICATION_REPLIES : null;
  return suppression != null && !message.author.bot && (message.guild_id == null || message.guild_id === guild.id) &&
    ((guild.system_channel_flags ?? 0) & suppression) === 0;
}
