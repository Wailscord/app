import { ChannelType } from "@/discord/types";
import { Permissions, hasPermission } from "@/utils/permissions";
import { channelPermissions } from "../permissions";
import { fail, notFound, ok, type Handler, type Route } from "./core";
import { addFollower } from "./guildWebhooks";

const createFollower: Handler = ({ params: [sourceId], body }, state) => {
  const targetId = body.webhook_channel_id;
  if (typeof targetId !== "string") return fail(400, 50035, "Invalid webhook_channel_id");
  const source = state.channels.get(sourceId);
  const target = state.channels.get(targetId);
  if (!source || !target) return notFound("Channel");
  if (source.type !== ChannelType.GUILD_ANNOUNCEMENT || target.type !== ChannelType.GUILD_TEXT) {
    return fail(400, 50024, "Invalid channel type");
  }
  const permissions = channelPermissions(state);
  if (!hasPermission(permissions(source), Permissions.VIEW_CHANNEL) ||
    !hasPermission(permissions(target), Permissions.VIEW_CHANNEL | Permissions.MANAGE_WEBHOOKS)) {
    return fail(403, 50013, "Missing Permissions");
  }
  return addFollower(state, source, target);
};

export const followChannelRoutes: Route[] = [
  { method: "POST", pattern: /^\/channels\/(\d+)\/followers$/, handler: createFollower },
  { method: "GET", pattern: /^\/channels\/\d+\/follower-stats$/, handler: () => ok({ guilds_following: 3, users_seen_ever: 240 }) },
];
