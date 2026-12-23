import type { Channel, Message, User } from "@/discord/types";
import { getLocale, t, type MessageKey } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { friendAcceptedPreview } from "./friendAcceptedCopy";
import { gameChatApplicationId, gameChatVisible } from "./gameChatCopy";
import { getPublicActivity, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { voiceSessionPreview } from "./voiceSessionCopy";
import { useGuild, useMember, useRelationship, useUser } from "@/stores";
import { displayName, timestampFromId } from "@/utils";
import { MessageType } from "../../constants";
import type { Restriction } from "../../restrictions";
import { hasMusicEvent, leaderboardCaption, musicCaption } from "./guildSpaceCopy";

const JOIN_KEYS: MessageKey[] = ["Jm6e0x", "MGRnRT", "EXOEGh", "5uCTFN", "rl45Qo", "Bh9zpQ", "RdEy1J", "qcdp00", "F7w2Ru", "gSyOgK", "uYgqv7", "b/1SBX", "LhebZF"];
const SYSTEM_REPLY_TYPES: ReadonlySet<number> = new Set([
  MessageType.USER_JOIN, MessageType.ROLE_SUBSCRIPTION_PURCHASE, MessageType.PURCHASE_NOTIFICATION, MessageType.GUILD_APPLICATION_PREMIUM_SUBSCRIPTION,
  MessageType.PRIVATE_CHANNEL_INTEGRATION_ADDED, MessageType.PRIVATE_CHANNEL_INTEGRATION_REMOVED, MessageType.GUILD_SPACE_MESSAGE,
  MessageType.GUILD_INCIDENT_ALERT_MODE_ENABLED, MessageType.GUILD_INCIDENT_ALERT_MODE_DISABLED,
  MessageType.FRIEND_REQUEST_ACCEPTED, MessageType.VOICE_SESSION, MessageType.GUILD_STREAM,
  MessageType.CHANNEL_LINKED_TO_LOBBY, MessageType.IN_GAME_MESSAGE_NUX, MessageType.PREMIUM_GROUP_INVITE, MessageType.PREMIUM_REFERRAL,
]);

export function joinMessageKey(id: string): MessageKey {
  return JOIN_KEYS[timestampFromId(id) % JOIN_KEYS.length];
}

function usePreviewName(id: string | undefined, channel: Channel, fallback?: User) {
  const user = useUser(id) ?? fallback;
  const member = useMember(channel.guild_id, id);
  const relationship = useRelationship(id ?? "");
  return user ? displayName(user, member, channel.guild_id == null ? relationship : undefined) : null;
}

export function guildProductPurchase(message: Message, channel: Channel) {
  const notice = message.purchase_notification;
  if (notice?.type !== 0 || !channel.guild_id || message.guild_id && message.guild_id !== channel.guild_id) return;
  const product = notice.guild_product_purchase;
  if (typeof product?.product_name === "string" && product.product_name.trim()) return product;
}

function guildSpaceReply(message: Message, content: string, subject: string | null, previous: string | null): string {
  const caption = musicCaption(message.guild_space_data?.music, subject) ??
    leaderboardCaption(message.guild_space_data?.leaderboard, subject, previous);
  return caption ? t(caption.message, caption.values) : content;
}

export function incidentTime(value: string, short = false) {
  const end = Date.parse(value);
  if (!Number.isFinite(end)) return "";
  return dateFormatter(getLocale(), short ? "incident-reply" : "incident-end", {
    hour: "numeric", minute: "2-digit", ...(!short && { month: "2-digit", day: "2-digit", year: "numeric" }),
  }).format(end);
}

export function useSystemReplyContent(message: Message | null | undefined, channel: Channel, reason: Restriction | null): string | undefined {
  const source = message && !reason && SYSTEM_REPLY_TYPES.has(message.type) ? message : undefined;
  const music = source?.guild_space_data?.music;
  const board = source?.guild_space_data?.leaderboard;
  const username = usePreviewName(source?.author.id, channel, source?.author);
  const actor = usePreviewName(source?.actor?.id, channel, source?.actor);
  const subject = usePreviewName(hasMusicEvent(music?.event) ? music?.user_id ?? undefined : board?.user_id ?? undefined, channel);
  const previous = usePreviewName(board?.secondary_user_id ?? undefined, channel);
  const incident = source?.type === MessageType.GUILD_INCIDENT_ALERT_MODE_ENABLED || source?.type === MessageType.GUILD_INCIDENT_ALERT_MODE_DISABLED;
  const guild = useGuild(incident || source?.type === MessageType.ROLE_SUBSCRIPTION_PURCHASE ? channel.guild_id : undefined);
  const stream = source?.type === MessageType.GUILD_STREAM ? source : undefined;
  const gameNotice = source?.type === MessageType.CHANNEL_LINKED_TO_LOBBY || source?.type === MessageType.IN_GAME_MESSAGE_NUX;
  const hidden = useStreamerMode((s) => (stream || gameNotice) && hidePersonalInformation(s));
  useVoiceStateStore(() => stream && !hidden && getVoiceState(channel.guild_id, stream.author.id));
  const game = useApplications(() => gameNotice && !hidden && source.application_id ? getPublicActivity(source.application_id) : undefined);
  const caption = useAccess(() => {
    if (hidden) return;
    if (stream) return voiceSessionPreview(stream, channel);
    if (game && source && gameChatApplicationId(source, channel) === game.id && gameChatVisible(game, channel)) {
      return t(source.type === MessageType.CHANNEL_LINKED_TO_LOBBY ? "mAtJTC" : "m7Lwas", {
        username, applicationName: game.name, gameName: game.name,
      });
    }
  });
  if (!source) return;
  switch (source.type) {
    case MessageType.PREMIUM_REFERRAL:
      return t("8CVUrV");
    case MessageType.PREMIUM_GROUP_INVITE:
      return t("aFBQ3d");
    case MessageType.FRIEND_REQUEST_ACCEPTED:
      return friendAcceptedPreview(source, channel) ?? "";
    case MessageType.VOICE_SESSION:
      return voiceSessionPreview(source, channel) ?? "";
    case MessageType.GUILD_STREAM:
    case MessageType.CHANNEL_LINKED_TO_LOBBY:
    case MessageType.IN_GAME_MESSAGE_NUX:
      return caption ?? "";
    case MessageType.GUILD_INCIDENT_ALERT_MODE_ENABLED:
    case MessageType.GUILD_INCIDENT_ALERT_MODE_DISABLED: {
      if (!guild || source.channel_id !== channel.id || (source.guild_id && source.guild_id !== guild.id)) return "";
      if (source.type === MessageType.GUILD_INCIDENT_ALERT_MODE_DISABLED) return t("axmbpm", { username, guildName: guild.name });
      const time = incidentTime(source.content, true);
      return time && t("iOuWPk", { username, guildName: guild.name, time });
    }
    case MessageType.USER_JOIN:
      return source.author.bot
        ? t(actor == null ? "EAkHd2" : "x6G/Rr", { appName: username, username: actor })
        : t(joinMessageKey(source.id), { username });
    case MessageType.ROLE_SUBSCRIPTION_PURCHASE: {
      const data = source.role_subscription_data;
      const months = data?.total_months_subscribed ?? 0;
      const renewal = data?.is_renewal ?? false;
      const key = months > 0 ? renewal ? "Iy66M7" : "eCgb2W" : renewal ? "mPTTdv" : "mYjFFx";
      return t(key, { username, guildName: guild?.name, tierName: data?.tier_name, months });
    }
    case MessageType.PURCHASE_NOTIFICATION: {
      const product = guildProductPurchase(source, channel);
      return product && t("w4iXs+", { username, productName: product.product_name });
    }
    case MessageType.GUILD_APPLICATION_PREMIUM_SUBSCRIPTION:
      return t(source.application != null ? "Tes5Ou" : "PUJtgi", { username, applicationName: source.application?.name });
    case MessageType.PRIVATE_CHANNEL_INTEGRATION_ADDED:
      return t(source.application != null ? "8r+Z+I" : "ojysqe", { username, otherUsername: source.application?.name });
    case MessageType.PRIVATE_CHANNEL_INTEGRATION_REMOVED:
      return t(source.application != null ? "zmc0mq" : "x2CN/Z", { username, otherUsername: source.application?.name });
    case MessageType.GUILD_SPACE_MESSAGE: {
      const snapshot = source.message_reference?.type === 1 ? source.message_snapshots?.[0]?.message : undefined;
      return guildSpaceReply(source, (snapshot ?? source).content ?? "", subject, previous);
    }
  }
}
