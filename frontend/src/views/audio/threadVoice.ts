import { ChannelType, type Channel } from "@/discord/types";
import { gameForum } from "@/stores/actions/forumCreate";
import { fixedForumTag } from "@/stores/forum";

export function gameThreadVoice(thread: Channel, parent: Channel | undefined): boolean {
  return thread.type === ChannelType.PUBLIC_THREAD && !!thread.guild_id && !!parent && thread.parent_id === parent.id &&
    parent.guild_id === thread.guild_id && gameForum(parent) &&
    !parent.available_tags?.some((tag) => fixedForumTag(parent, tag) && thread.applied_tags?.includes(tag.id));
}
