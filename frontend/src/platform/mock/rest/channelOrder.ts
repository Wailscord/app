import { ChannelType, type Channel } from "@/discord/types";
import { dispatch } from "../emitter";
import { fail, isRecord, noContent, notFound, type Route } from "./core";

export const channelOrderRoute: Route = {
  method: "PATCH",
  pattern: /^\/guilds\/(\d+)\/channels$/,
  handler({ params: [guildId], items }, s) {
    const invalid = () => fail(400, 50035, "Invalid Form Body");
    if (!items) return invalid();
    const edits = new Map<Channel, Partial<Channel>>();
    for (const item of items) {
      if (!isRecord(item) || typeof item.id !== "string") return invalid();
      const channel = s.channels.get(item.id);
      if (!channel || channel.guild_id !== guildId || channel.thread_metadata) return notFound("Channel");
      if (typeof item.position !== "number" || !Number.isInteger(item.position) || item.position < 0) return invalid();
      const patch: Partial<Channel> = { position: item.position };
      if (item.parent_id !== undefined) {
        if (channel.type === ChannelType.GUILD_CATEGORY) return invalid();
        if (item.parent_id === null) patch.parent_id = null;
        else {
          const category = s.channels.get(String(item.parent_id));
          if (category?.type !== ChannelType.GUILD_CATEGORY || category.guild_id !== guildId) return invalid();
          patch.parent_id = category.id;
          if (item.lock_permissions) patch.permission_overwrites = structuredClone(category.permission_overwrites ?? []);
        }
      }
      edits.set(channel, patch);
    }
    for (const [channel, patch] of edits) {
      Object.assign(channel, patch);
      dispatch("CHANNEL_UPDATE", channel);
    }
    return noContent();
  },
};
