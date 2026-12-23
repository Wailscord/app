import type { Emoji } from "@/discord/types";
import type { TypingEmoji, TypingStyle } from "@/discord/typingStyle";
import { snowflake } from "@/utils/snowflake";
import { allUnicode, customEmoji, type PickerEmoji } from "@/views/expression/emojiData";
import { getChannel, isThread } from "./channel";
import { usablePackEmoji, useEmojiPacks } from "./emojiPacks";
import { getEmojis, getGuilds, isJoinedGuild, isUnavailable } from "./guild";
import { getMember } from "./member";
import { computePermissions } from "./permission";
import { getCurrentUserId } from "./user";
import { Permissions } from "@/utils/permissions";

function allowed(emoji: Emoji, roles: readonly string[]) {
  return emoji.available !== false && (!emoji.roles?.length || emoji.roles.some((id) => roles.includes(id)));
}

function eachEligible(consume: (id: string, emoji: Emoji, guildId: string) => boolean) {
  const me = getCurrentUserId();
  if (!me) return false;
  for (const guild of getGuilds()) {
    if (!isJoinedGuild(guild.id) || isUnavailable(guild.id)) continue;
    const member = getMember(guild.id, me);
    if (!member || member.pending || ((member.flags ?? 0) & 16)) continue;
    for (const emoji of getEmojis(guild.id)) {
      if (snowflake(emoji.id) && allowed(emoji, member.roles) && consume(emoji.id, emoji, guild.id)) return true;
    }
  }
  return false;
}

export function usableTypingEmoji(id: string): boolean {
  if (useEmojiPacks.getState().byEmoji.has(id)) return usablePackEmoji(id, true);
  return eachEligible((candidate) => candidate === id);
}

export function typingEmojiChoices() {
  const choices = new Map<string, PickerEmoji>();
  eachEligible((id, emoji, guildId) => {
    choices.set(id, customEmoji(emoji, guildId));
    return false;
  });
  return choices;
}

export function typingEmojiPool(): TypingEmoji[] {
  const pool: TypingEmoji[] = [];
  for (const emoji of allUnicode()) if (emoji.type === "unicode") pool.push({ unicode_emoji: emoji.surrogates });
  eachEligible((id, emoji) => {
    pool.push({ custom_emoji_id: id, animated: emoji.animated });
    return false;
  });
  return pool;
}

export function typingArtAllowed(channelId: string, sender: string, style: TypingStyle) {
  const channel = getChannel(channelId);
  if (!channel) return false;
  const guildId = channel.guild_id;
  if (!guildId || !style.emojis.length) return true;
  const local = getEmojis(guildId), packs = useEmojiPacks.getState().byEmoji;
  const external = style.emojis.some((item) => "custom_emoji_id" in item && !packs.has(item.custom_emoji_id) &&
    !local.some((emoji) => item.custom_emoji_id === emoji.id));
  if (!external) return true;
  const context = isThread(channel) ? getChannel(channel.parent_id) ?? channel : channel;
  return (computePermissions(context, sender) & Permissions.USE_EXTERNAL_EMOJIS) !== 0n;
}
