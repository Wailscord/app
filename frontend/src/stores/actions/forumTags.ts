import type { Channel, ForumTag } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel, isForumLike } from "../channel";
import { channelBarrier } from "../channelAccess";
import { emit } from "../dispatcher";
import { fixedForumTag, MAX_FORUM_TAGS, MAX_TAG_NAME, requiresTag } from "../forum";
import { can } from "../permission";
import { MANAGE_CHANNEL } from "./channelSettings";
import { communityEmojiBody } from "./guildExpressions";
import { ActionError, api, DiscordAPIError } from "./messages";

type TagFields = Omit<ForumTag, "id">;

type Change =
  | { action: "create"; fields: TagFields }
  | { action: "edit"; tag: ForumTag; fields: TagFields }
  | { action: "delete"; tag: ForumTag };

export function sameTag(a: TagFields, b: TagFields) {
  return a.name === b.name && a.moderated === b.moderated && a.emoji_id === b.emoji_id && a.emoji_name === b.emoji_name;
}

function managedForum(id: string) {
  const channel = getChannel(id);
  if (!channel?.guild_id || !isForumLike(channel) || channelBarrier(channel, channel.guild_id) || !can(MANAGE_CHANNEL, channel)) {
    throw new Error(t("RW4lJz"));
  }
  return channel;
}

export async function changeForumTag(channelId: string, change: Change) {
  const channel = managedForum(channelId);
  const tags = channel.available_tags ?? [];
  const path = `/channels/${channelId}/tags`;
  const fields = change.action === "delete" ? undefined : change.fields;
  if (change.action === "create") {
    if (tags.length >= MAX_FORUM_TAGS) throw new Error(t("4P+Xgt"));
  } else {
    const current = tags.find((tag) => tag.id === change.tag.id);
    if (!current || !sameTag(current, change.tag)) throw new Error(t("4P+Xgt"));
    if (fixedForumTag(channel, current)) throw new Error(t("FiKFKs"));
    if (requiresTag(channel) && (!fields || fields.moderated) && !tags.some((tag) => tag !== current && !tag.moderated)) {
      throw new Error(t("imcb5u"));
    }
  }
  if (fields && (!fields.name.trim() || fields.name.length > MAX_TAG_NAME)) throw new Error(t("4P+Xgt"));
  const body = fields && {
    name: fields.name.trim(), moderated: fields.moderated,
    ...(fields.emoji_id || fields.emoji_name ? communityEmojiBody(channel.guild_id, fields) : undefined),
  };
  let response: Channel;
  try {
    if (change.action === "create") response = await api("POST", path, body);
    else response = await api(change.action === "edit" ? "PUT" : "DELETE", `${path}/${change.tag.id}`, body);
  } catch (error) {
    if (error instanceof DiscordAPIError) {
      const title = t(change.action === "delete" ? "0ZkNDU" : "T8sBLJ");
      if (error.code === 40066) throw new ActionError(error, title, t("imcb5u"));
      const problems = error.body.errors;
      if (error.code === 50035 && problems && typeof problems === "object" && "emoji" in problems) throw new ActionError(error, title, t("aHt1Bd"));
    }
    throw error;
  }
  const current = managedForum(channelId);
  if (current.available_tags !== channel.available_tags) return;
  if (response.id !== channelId || !response.available_tags) throw new Error(t("4P+Xgt"));
  emit("CHANNEL_UPDATE", { id: channelId, available_tags: response.available_tags });
}
