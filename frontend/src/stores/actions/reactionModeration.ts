import type { Emoji, Message } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { isHistoryMessage } from "@/views/chat/constants";
import { getChannel, isActiveThread, isArchivedThread, isThread } from "../channel";
import { hasForumStarter } from "../forum";
import { getMessage, useMessageStore } from "../message";
import { sameEmoji, type ClientReaction } from "../messageList";
import { watchPageEdits } from "../pageEdits";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId, useUserStore } from "../user";
import { archiveThread } from "./channels";
import { requestInSession } from "./messages";
import { reactionAccess, reactionPath, setReaction } from "./reactions";

export function reactionSession() {
  const { channels, generation } = useMessageStore.getState();
  const { currentUserId, authSession } = useUserStore.getState();
  return () => {
    const history = useMessageStore.getState();
    const user = useUserStore.getState();
    return history.channels === channels && history.generation === generation &&
      user.currentUserId === currentUserId && user.authSession === authSession;
  };
}

function liveTarget(message: Message) {
  if (!isHistoryMessage(message) || !snowflake(message.channel_id) || !snowflake(message.id)) return;
  const channel = getChannel(message.channel_id);
  if (!channel || getRolePreview(channel.guild_id)) return;
  const stored = getMessage(channel.id, message.id);
  if (stored ? stored !== message : message.id !== channel.id || !hasForumStarter(channel.id)) return;
  if (isThread(channel) && !isActiveThread(channel) && !isArchivedThread(channel)) return;
  const access = reactionAccess(message);
  if (access === "create" || access === "update") return channel;
}

export function isEmojiReaction(reaction: ClientReaction): boolean {
  return reaction.me_vote == null && reaction.count_details?.vote == null &&
    ((reaction.count_details?.normal ?? reaction.count) > 0 || reaction.count_details?.burst > 0);
}

export function canRemoveAllReactions(message: Message): boolean {
  const channel = liveTarget(message);
  return !!channel?.guild_id && can(Permissions.MANAGE_MESSAGES, channel) && !!message.reactions?.some(isEmojiReaction);
}

function requireReaction(message: Message, emoji: Emoji) {
  const reaction = message.reactions?.find((r) => sameEmoji(r.emoji, emoji) && isEmojiReaction(r));
  if (!reaction) throw new Error(t("/YzI63"));
  return reaction;
}

async function moderate(message: Message, path: string, query?: Record<string, string[]>): Promise<void> {
  const channel = getChannel(message.channel_id);
  if (!channel || !canRemoveAllReactions(message)) throw new Error(t("/YzI63"));
  const current = reactionSession();
  let preview = message;
  const edits = !getMessage(channel.id, message.id) ? watchPageEdits((id) => id === channel.id) : undefined;
  edits?.follow([message], (rows) => { preview = rows[0]; });
  function beforeWrite() {
    if (!current() || preview !== message) throw new DOMException("Reaction target changed", "AbortError");
    const latest = getChannel(message.channel_id);
    if (!latest || isArchivedThread(latest) || !canRemoveAllReactions(message)) throw new Error(t("/YzI63"));
  }
  try {
    if (isArchivedThread(channel)) await archiveThread(channel, false);
    await requestInSession("DELETE", path, undefined, query, undefined, undefined, beforeWrite);
  } finally {
    edits?.stop();
  }
}

export async function removeAllReactions(message: Message, emoji?: Emoji): Promise<void> {
  const path = emoji === undefined ? `/channels/${message.channel_id}/messages/${message.id}/reactions`
    : reactionPath(message, requireReaction(message, emoji).emoji);
  await moderate(message, path);
}

export async function removeReactionUser(message: Message, emoji: Emoji, burst: boolean, userId: string): Promise<void> {
  if (!snowflake(userId) || !liveTarget(message)) throw new Error(t("/YzI63"));
  const reaction = requireReaction(message, emoji);
  const mine = burst ? reaction.me_burst : reaction.me;
  if (userId === getCurrentUserId()) {
    if (mine) await setReaction(message, reaction.emoji, false, burst);
    return;
  }
  const count = burst ? reaction.count_details?.burst : reaction.count_details?.normal ?? reaction.count;
  if (!(count > Number(mine))) throw new Error(t("/YzI63"));
  await moderate(message, `${reactionPath(message, reaction.emoji)}/${burst ? 1 : 0}/${userId}`, {
    location: ["Message"], burst: [String(burst)],
  });
}
