import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel, isInterviewChannel, isListedConversation, isModeratorReportChannel } from "@/stores/channel";
import { getRelationship, isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUser, getUser } from "@/stores/user";
import { displayName } from "@/utils/names";

function recipient(channel: Channel) {
  const { recipients, recipient_ids: ids } = channel;
  if (channel.type !== ChannelType.DM || channel.guild_id != null || channel.parent_id != null ||
    !isListedConversation(channel) || isInterviewChannel(channel) || isModeratorReportChannel(channel)) return;
  const id = ids?.[0] ?? recipients?.[0]?.id;
  if (ids != null && (!Array.isArray(ids) || ids.length !== 1 || ids[0] !== id)) return;
  if (recipients != null && (!Array.isArray(recipients) || recipients.length > 1 || (recipients.length && recipients[0]?.id !== id))) return;
  return id;
}

export function directFriendCandidate(channel: Channel) {
  const me = getCurrentUser();
  const current = getChannel(channel.id);
  const id = current && recipient(current);
  if (!me || !id || id === me.id || (current !== channel && recipient(channel) !== id) || isBlockedOrIgnored(id)) return;
  const user = getUser(id);
  if (!user || user.bot || user.system) return;
  return user;
}

export function directMessagePeer(message: Message, channel: Channel) {
  if (message.channel_id !== channel.id || message.guild_id != null || message.webhook_id != null) return;
  const user = directFriendCandidate(channel);
  if (user && (message.author.id === getCurrentUser()?.id || message.author.id === user.id)) return user;
}

export function friendAcceptedData(message: Message, channel: Channel) {
  const user = directMessagePeer(message, channel);
  if (!user) return;
  const note = typeof message.content === "string" && message.content !== "" ? message.content : undefined;
  return { user, own: message.author.id !== user.id, note, username: displayName(user, undefined, getRelationship(user.id)) };
}

export function friendAcceptedPreview(message: Message, channel: Channel): string | null {
  const data = friendAcceptedData(message, channel);
  if (!data) return null;
  const { own, note, username } = data;
  return t(note ? own ? "6pQebO" : "bNrwDM" : own ? "REfFZs" : "hyPOTm", { username, note });
}
