import { gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { isAgeRestrictedChannel } from "@/stores/channel";
import { canReadHistory } from "@/stores/channelAccess";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { MessageType } from "../../constants";
import { directMessagePeer } from "./friendAcceptedCopy";
import { guildNoticeAccount } from "./voiceSessionCopy";

export function gameChatApplicationId(message: Message, channel: Channel) {
  const id = message.application_id;
  if (!snowflake(id) || message.message_reference?.type === 1 || !canReadHistory(channel)) return;
  if (message.type === MessageType.IN_GAME_MESSAGE_NUX) {
    if (directMessagePeer(message, channel)?.id === message.author.id) return id;
  } else if (message.type === MessageType.CHANNEL_LINKED_TO_LOBBY && channel.type === ChannelType.GUILD_TEXT &&
    !isBlockedOrIgnored(message.author.id) && guildNoticeAccount(message, channel)) return id;
}

export function gameChatVisible(app: ApplicationRecord, channel: Channel) {
  const user = getCurrentUser();
  return !!user && !!app.name && (!gameIsRestricted(app, false) || (user.nsfw_allowed === true &&
    (channel.type === ChannelType.DM || isAgeRestrictedChannel(channel))));
}
