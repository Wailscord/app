import { ChannelType, type Channel, type User } from "@/discord/types";
import { emojiAccess } from "@/stores/actions/activityReply";
import { surrogateToName } from "@/markdown/emoji";
import { getChannel, isPrivateChannel, isThread } from "@/stores/channel";
import { useEmojiPacks } from "@/stores/emojiPacks";
import { getEmojis, getGuilds } from "@/stores/guild";
import { getMembers } from "@/stores/member";
import { getMemberListForChannel } from "@/stores/memberList";
import { getMessages } from "@/stores/message";
import { computePermissions } from "@/stores/permission";
import { getFriendNickname } from "@/stores/relationship";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { useUserSettingsStore } from "@/stores/userSettings";
import { privateChannelName } from "@/utils/names";
import { hasPermission, Permissions } from "@/utils/permissions";
import { rankEmojis } from "@/views/composer/autocomplete/queries";
import { customEmoji, customEmojiById, favoriteKeys, resolveEmojis, unicodeByFirstName, type PickerEmoji } from "@/views/expression/emojiData";

const present = (user: User | undefined): user is User => user != null;

function recipients(channel: Channel): User[] {
  return (channel.recipient_ids?.map(getUser) ?? channel.recipients ?? []).filter(present);
}

function threadMembers(thread: Channel, guildId: string): Set<string> {
  const ids = new Set(getMessages(thread.id).map((message) => message.author.id));
  for (const row of getMemberListForChannel(guildId, thread.id)?.rows ?? []) if (row?.type === "MEMBER") ids.add(row.userId);
  return ids;
}

export function getChannelMembers(channelId: string): User[] {
  const channel = getChannel(channelId);
  if (!channel) return [];
  if (isPrivateChannel(channel)) return [...recipients(channel), getCurrentUser()].filter(present);
  const { guild_id: guildId } = channel;
  const place = isThread(channel) ? getChannel(channel.parent_id) : channel;
  if (!guildId || !place) return [];
  const joined = channel.type === ChannelType.PRIVATE_THREAD ? threadMembers(channel, guildId) : undefined;
  return getMembers(guildId).filter(({ user_id: id }) => (!joined || joined.has(id)) && hasPermission(computePermissions(place, id), Permissions.VIEW_CHANNEL))
    .map(({ user_id: id }) => getUser(id)).filter(present);
}

export function getChannelName(channelId: string): string | undefined {
  const channel = getChannel(channelId);
  return channel && (isPrivateChannel(channel) ? privateChannelName(channel, recipients(channel), getFriendNickname) : channel.name ?? "");
}

export const getUsers = (): User[] => [...useUserStore.getState().users.values()];

export function getEmoji(key: string): PickerEmoji | undefined {
  if (!/^\d{17,20}$/.test(key)) return unicodeByFirstName(surrogateToName(key) ?? key);
  for (const { id } of getGuilds()) {
    const found = getEmojis(id).find((emoji) => emoji.id === key);
    if (found) return customEmoji(found, id);
  }
}

export const getEmojiAccess = (emojiId: string, channelId?: string) => emojiAccess(getChannel(channelId), emojiId);

export const searchEmojis = (query: string, limit = 10): PickerEmoji[] => rankEmojis(query).slice(0, limit);

export function getFavoriteEmojis(): PickerEmoji[] {
  const { favoriteEmojis } = useUserSettingsStore.getState().frecency as { favoriteEmojis?: { emojis?: string[] } };
  return favoriteEmojis?.emojis ? resolveEmojis(favoriteKeys(favoriteEmojis.emojis), customEmojiById(useEmojiPacks.getState().packs)) : [];
}
