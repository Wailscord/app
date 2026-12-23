import type { Channel } from "@/discord/types";
import { compareIds, timestampFromId } from "@/utils/snowflake";
import { getActiveThreads, isForumLike } from "./channel";
import { getGuild } from "./guild";
import { hasUnread, useReadStateStore } from "./readState";

export function isNewPost(post: Channel): boolean {
  const { states } = useReadStateStore.getState();
  const since = states.get(post.parent_id ?? "")?.ackAtSelect;
  if (!since || states.get(post.id)?.persisted || compareIds(post.id, since) <= 0) return false;
  const joined = Date.parse(getGuild(post.guild_id)?.joined_at ?? "");
  return !Number.isFinite(joined) || timestampFromId(post.id) > joined;
}

export function newPostCount(forum: Channel): number {
  if (!forum.guild_id || !isForumLike(forum)) return 0;
  return getActiveThreads(forum.guild_id, forum.id).filter(isNewPost).length;
}

export function unreadPostCount(forum: Channel): number {
  const { states } = useReadStateStore.getState();
  const ack = states.get(forum.id)?.ackMessageId;
  if (!ack || !forum.guild_id || !isForumLike(forum)) return 0;
  return getActiveThreads(forum.guild_id, forum.id).filter(({ id }) => hasUnread(id) && compareIds(states.get(id)?.lastMessageId, ack) > 0).length;
}
