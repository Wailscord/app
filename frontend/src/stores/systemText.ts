import type { Channel, Message, User } from "@/discord/types";
import { t } from "@/i18n";
import { displayName } from "@/utils/names";
import { MessageType } from "@/views/chat/constants";
import { joinMessageKey } from "@/views/chat/message/system/replyCopy";
import { getChannel, getForumParent, isThread } from "./channel";
import { getGuild } from "./guild";
import { getMember } from "./member";
import { getMessage } from "./message";
import { getRelationship } from "./relationship";
import { getCurrentUserId, getUser } from "./user";

function autoModText(message: Message, guildName: string): string | undefined {
  const notice = message.embeds.find((embed) => embed.type === "auto_moderation_notification");
  if (!notice) return;
  const kind = notice.fields?.find(({ name }) => name === "notification_type")?.value;
  return t(kind === "activity_alerts_enabled" ? "wt3ZUM" : kind === "interaction_blocked" ? "AkqI0g" : "a+lJKl", { guildName });
}

function subscriptionText({ role_subscription_data: data }: Message, username: string, guildName: string | undefined) {
  const months = data?.total_months_subscribed ?? 0;
  const key = months > 0 ? data?.is_renewal ? "OQ0OUy" : "+N9bxq" : data?.is_renewal ? "OxP1NC" : "6Z1E+7";
  return t(key, { username, tierName: data?.tier_name, guildName, months });
}

export function systemText(message: Message, channel: Channel): string | undefined {
  const guildId = channel.guild_id;
  const name = (user: User) => displayName(getUser(user.id) ?? user, getMember(guildId, user.id), guildId ? null : getRelationship(user.id));
  const username = name(message.author);
  const guild = getGuild(guildId);
  switch (message.type) {
    case MessageType.RECIPIENT_ADD: {
      const target = message.mentions[0];
      return target && t("7/Xl0S", { username, otherUsername: name(target) });
    }
    case MessageType.RECIPIENT_REMOVE: {
      const target = message.mentions[0];
      return target && (target.id === message.author.id ? t("Qn5+Lf", { username }) : t("QtZ0RD", { username, otherUsername: name(target) }));
    }
    case MessageType.CALL: return message.call && !message.call.participants.includes(getCurrentUserId() ?? "") ? t("DbgSA0", { username }) : undefined;
    case MessageType.CHANNEL_NAME_CHANGE: return t(getForumParent(channel) ? "qa0e/n" : isThread(channel) ? "yREUp4" : "XCPMEG", { username, channelName: message.content });
    case MessageType.CHANNEL_ICON_CHANGE: return t("wypJZ0", { username });
    case MessageType.CHANNEL_PINNED_MESSAGE: return t("/M60j0", { username });
    case MessageType.USER_JOIN:
      return !message.author.bot ? t(joinMessageKey(message.id), { username }) : message.actor
        ? t("x6G/Rr", { appName: username, username: name(message.actor) }) : t("EAkHd2", { appName: username });
    case MessageType.GUILD_BOOST: case MessageType.GUILD_BOOST_TIER_1: case MessageType.GUILD_BOOST_TIER_2: case MessageType.GUILD_BOOST_TIER_3:
      return t("ihxM9x", { username });
    case MessageType.THREAD_STARTER_MESSAGE: {
      const ref = message.message_reference;
      const starter = ref?.channel_id && ref.message_id ? getMessage(ref.channel_id, ref.message_id) : message.referenced_message;
      return t("B8H+Cl", { username: starter ? name(starter.author) : username, threadName: getChannel(channel.id)?.name ?? "" });
    }
    case MessageType.ROLE_SUBSCRIPTION_PURCHASE: return subscriptionText(message, username, guild?.name);
    case MessageType.AUTO_MODERATION_ACTION: return guild && autoModText(message, guild.name);
  }
}
