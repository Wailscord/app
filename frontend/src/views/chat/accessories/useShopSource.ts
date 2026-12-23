import { useCallback } from "react";
import type { Channel, Message } from "@/discord/types";
import { originalMessage } from "@/extensions/useDisplayedMessage";
import { renderEmbeds, useUserSetting } from "@/stores";
import { getSelectedChannelId, useSelectedChannelId } from "@/stores/selected";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { isHistoryMessage } from "../constants";
import { getChannel, isInterviewChannel, isListedConversation, isModeratorReportChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember } from "@/stores/member";
import { getMessage, useMessage } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { messageRestriction } from "../restrictions";

export function useShopSource(message: Message, channel: Channel, kind: "embed" | "interaction" = "embed") {
  const auth = useUserStore((s) => s.authSession);
  const connection = useLurkingStore((s) => s.connected ? s.generation : null);
  const restriction = useRelationshipStore(() => messageRestriction(message));
  const original = useMessage(channel.id, message.id);
  const allowed = useCallback(() => {
    const source = getChannel(channel.id);
    if (!source || message.channel_id !== source.id || source.type !== channel.type || source.guild_id !== channel.guild_id ||
      !canReadHistory(source) || isInterviewChannel(source) || isModeratorReportChannel(source)) return false;
    return source.guild_id ? isJoinedGuild(source.guild_id) && !getMember(source.guild_id, getCurrentUserId())?.pending : isListedConversation(source);
  }, [message.channel_id, channel.id, channel.type, channel.guild_id]);
  const current = useCallback(() => {
    const gateway = useLurkingStore.getState();
    return !!auth && auth === useUserStore.getState().authSession && gateway.connected && connection === gateway.generation &&
      getMessage(channel.id, message.id) === originalMessage(message) && !messageRestriction(message) && (kind === "interaction" || renderEmbeds()) && allowed();
  }, [allowed, auth, connection, message, channel.id, kind]);
  const readable = useAccess(allowed);
  return readable && auth && connection !== null && !restriction && original === originalMessage(message) ? current : undefined;
}

export function usePrivateShareSource(message: Message, channel: Channel) {
  const source = useShopSource(message, channel);
  const selected = useSelectedChannelId();
  const enabled = useUserSetting(renderEmbeds);
  const hidden = useStreamerMode(hidePersonalInformation);
  const current = useCallback(() => !!source?.() && getSelectedChannelId() === channel.id &&
    !hidePersonalInformation(useStreamerMode.getState()), [source, channel.id]);
  return enabled && !hidden && selected === channel.id && source && isHistoryMessage(message) && current() ? current : undefined;
}
