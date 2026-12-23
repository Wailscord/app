import type { Channel, Emoji } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { nameToSurrogate } from "@/markdown";
import { getChannelMessages, getCurrentUserId, getEmojis } from "@/stores";
import { deleteMessage, editMessage } from "@/stores/actions/messages";
import { reactionAccess, setReaction } from "@/stores/actions/reactions";
import { customEmojiById } from "@/views/expression/emojiData";
import { isEditableMessage } from "@/views/chat/constants";

const REACTION = /^\+:(.+?): *$/;
const REPLACE = /^s\/([^/\\]*(?:\\.[^/\\]*)*)\/([^/\\]*(?:\\.[^/\\]*)*)(?:\/([g]*))?$/;

function namedEmoji(channel: Channel, name: string): Emoji | undefined {
  const own = channel.guild_id ? getEmojis(channel.guild_id).find((emoji) => emoji.id && emoji.name === name) : undefined;
  if (own) return { id: own.id, name: own.name, animated: own.animated };
  const surrogate = nameToSurrogate(name);
  if (surrogate) return { id: null, name: surrogate };
  for (const emoji of customEmojiById().values()) {
    if (emoji.type === "custom" && emoji.name === name) return { id: emoji.id, name, animated: emoji.animated };
  }
}

export function textShortcut(channel: Channel, value: string): (() => Promise<void>) | undefined {
  const { messages, ready } = getChannelMessages(channel.id);
  const reaction = REACTION.exec(value);
  if (reaction && ready) {
    const last = messages.at(-1), emoji = namedEmoji(channel, reaction[1]);
    if (!last || !emoji || reactionAccess(last) !== "create" && reactionAccess(last) !== "update") return;
    return () => setReaction(last, emoji);
  }
  const replace = REPLACE.exec(value);
  if (!replace) return;
  const me = getCurrentUserId();
  const last = messages.findLast((message) => message.author.id === me && isEditableMessage(message));
  if (!last) return async () => {};
  const [from, to] = [replace[1], replace[2]].map((part) => part.replaceAll(/\\([*?+/])/g, "$1"));
  const content = replace[3]?.includes("g") ? last.content.replaceAll(from, to) : last.content.replace(from, to);
  if (!content.trim() && !last.attachments.length) return () => deleteMessage(channel.id, last.id);
  return async () => {
    if (content === last.content) return;
    await editMessage(channel.id, last.id, applyHooks("message.content", content, { channelId: channel.id, messageId: last.id }));
  };
}
