import { isGreetingMessage, greetingSticker, WELCOME_STICKERS } from "@/discord/greet";
import type { Channel, Message } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { historyBarrier } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { canSendMessages } from "../guildVerification";
import { getMember } from "../member";
import { getMessages } from "../message";
import { can } from "../permission";
import { getCurrentUserId, useUserStore } from "../user";
import { api } from "./messages";

export function greetingChannel(message: Message, userId: string | undefined) {
  const channel = getChannel(message.channel_id);
  if (!channel?.guild_id || !userId || userId !== getCurrentUserId()) return null;
  const guild = getGuild(channel.guild_id);
  if (!guild || !isGreetingMessage(message, guild) || historyBarrier(channel, guild.id) ||
      getMember(guild.id, userId)?.pending || !canSendMessages(channel)) return null;
  return channel;
}

export async function sendGreeting(message: Message, userId: string, stickerId = greetingSticker(message, userId).id): Promise<void> {
  const channel = greetingChannel(message, userId);
  if (!channel) throw new Error(t("w6zHX/"));
  const seconds = channel.rate_limit_per_user ?? 0;
  if (seconds > 0 && !can(Permissions.BYPASS_SLOWMODE, channel)) {
    const last = getMessages(channel.id).findLast((m) => m.author.id === userId && m.state !== "SEND_FAILED");
    if (last && Date.parse(last.timestamp) + seconds * 1000 > Date.now()) throw new Error(t("iffJIr"));
  }
  const session = useUserStore.getState().authSession;
  const stickerIds = [stickerId];
  const reply = await api<Message>("POST", `/channels/${channel.id}/greet`, {
    sticker_ids: stickerIds,
    message_reference: { guild_id: channel.guild_id, channel_id: channel.id, message_id: message.id },
  }, undefined, { context: { location: "greet" } });
  if (userId !== getCurrentUserId() || session !== useUserStore.getState().authSession) {
    throw new DOMException("The Discord session changed", "AbortError");
  }
  emit("MESSAGE_CREATE", reply);
  emit("STICKER_TRACK_USAGE", { stickerIds });
}

export async function sendDirectGreeting({ id }: Channel, stickerId = WELCOME_STICKERS[0].id): Promise<void> {
  const session = useUserStore.getState().authSession;
  const stickerIds = [stickerId];
  const message = await api<Message>("POST", `/channels/${id}/greet`, { sticker_ids: stickerIds }, undefined, { context: { location: "In-channel greet" } });
  if (!session || session !== useUserStore.getState().authSession) return;
  emit("MESSAGE_CREATE", message);
  emit("STICKER_TRACK_USAGE", { stickerIds });
}
