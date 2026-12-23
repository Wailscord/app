import type { ForumTag } from "@/discord/types";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { isForumLike } from "@/stores/channel";
import { fixedForumTag, MAX_FORUM_TAGS, requiresTag } from "@/stores/forum";
import { hasPermission } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { sf } from "../util";
import { fail, notFound, ok, type Req, type Route } from "./core";

let sequence = 0;

function changeTag({ params: [channelId, id], method, body }: Req, state: MockState) {
  const channel = state.channels.get(channelId);
  if (!channel || !isForumLike(channel)) return notFound("Channel");
  if (!hasPermission(channelPermissions(state)(channel), MANAGE_CHANNEL)) {
    return fail(403, 50013, "Missing Permissions");
  }
  const tags = channel.available_tags?.slice() ?? [];
  const index = tags.findIndex((tag) => tag.id === id);
  if (id && index === -1) return notFound("Tag");
  if (id && fixedForumTag(channel, tags[index])) return fail(403, 50013, "Protected tag");
  if (method === "DELETE") tags.splice(index, 1);
  else {
    const { name, emoji_id, emoji_name } = body;
    if (typeof name !== "string" || !name.trim() || name.length > 50 || (!id && tags.length >= MAX_FORUM_TAGS) ||
        (emoji_id != null && (typeof emoji_id !== "string" || emoji_name != null)) || (emoji_name != null && typeof emoji_name !== "string")) {
      return fail(400, 50035, "Invalid tag");
    }
    const tag: ForumTag = {
      id: id ?? sf(Date.now(), ++sequence), name, emoji_id: emoji_id ?? null, emoji_name: emoji_name ?? null, moderated: body.moderated === true,
    };
    if (id) tags[index] = tag;
    else tags.push(tag);
  }
  if (requiresTag(channel) && tags.every((tag) => tag.moderated)) return fail(400, 40066, "Non-moderated tag required");
  channel.available_tags = tags;
  dispatch("CHANNEL_UPDATE", channel);
  return ok(channel);
}

export const forumTagRoutes: Route[] = [
  { method: "POST", pattern: /^\/channels\/(\d+)\/tags$/, handler: changeTag },
  { method: "PUT", pattern: /^\/channels\/(\d+)\/tags\/(\d+)$/, handler: changeTag },
  { method: "DELETE", pattern: /^\/channels\/(\d+)\/tags\/(\d+)$/, handler: changeTag },
];
