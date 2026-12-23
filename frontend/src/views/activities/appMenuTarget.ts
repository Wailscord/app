import type { MainActivityApplication, MainActivityResourceMenu } from "@/discord/mainActivity";
import { getChannel, isModeratorReportChannel, isPrivateChannel } from "@/stores/channel";
import { canReadHistory, channelBarrier, useAccess } from "@/stores/channelAccess";
import { useAppChannelProfileUser } from "@/stores/channelActivity";
import { isJoinedGuild } from "@/stores/guild";
import { getMessage, useMessageStore } from "@/stores/message";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { isHistoryMessage } from "@/views/chat/constants";

export function useAppMenuTarget(app: MainActivityApplication, owner: string, guildId: string, menu: MainActivityResourceMenu) {
  const account = useUserStore(getCurrentUserId);
  const user = useAppChannelProfileUser(app, guildId, menu.type === "user" ? menu.id : "");
  const channelId = menu.type === "channel" ? menu.id : menu.type === "message" ? menu.channel_id : undefined;
  const channel = useAccess(() => {
    const current = getChannel(channelId);
    if (!current || current.guild_id !== guildId || !isJoinedGuild(guildId) || isPrivateChannel(current) ||
      isModeratorReportChannel(current) || (menu.type === "message" ? !canReadHistory(current) : channelBarrier(current, guildId))) return;
    return current;
  });
  const message = useMessageStore(() => channel && menu.type === "message" ? getMessage(channel.id, menu.id) : undefined);
  const blocked = useRelationshipStore(() => !!message && isBlockedOrIgnored(message.author.id));
  if (account !== owner) return;
  switch (menu.type) {
    case "image": return { type: "image", value: menu.url } as const;
    case "user": return user && { type: "user", value: user } as const;
    case "channel": return channel && { type: "channel", value: channel } as const;
    case "message":
      if (message && channel && message.channel_id === channel.id && (!message.guild_id || message.guild_id === guildId) &&
        isHistoryMessage(message) && !blocked) {
        return { type: "message", value: message, channel } as const;
      }
  }
}

export type AppMenuTarget = NonNullable<ReturnType<typeof useAppMenuTarget>>;
