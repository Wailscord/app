import { ChannelType, type Channel } from "@/discord/types";
import { channelPath, getRoute, navigate } from "@/router";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { channelBarrier } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { getChannelUnreadState } from "@/stores/readState";
import { Permissions } from "@/utils/permissions";
import { canJoinCall, voiceEntryAllowed } from "@/views/audio/calls";
import { openVoiceChat } from "@/views/audio/callShortcuts";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { livingRoomBucket } from "@/views/audio/living/layout";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";

function sameRow(channel: Channel) {
  const current = getChannel(channel.id);
  return current && current.type === channel.type && current.guild_id === channel.guild_id && current.parent_id === channel.parent_id &&
    current.name === channel.name ? current : undefined;
}

export function activateVoiceRow(expected: Channel, chatOnly: boolean, event: MouseEvent | KeyboardEvent, silentEntrance = false) {
  if (!event.isTrusted || document.hidden || !document.hasFocus() || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const channel = sameRow(expected);
  const guildId = channel?.guild_id;
  if (!channel || !guildId || !isVoiceChannel(channel) || channelBarrier(channel, guildId) === "denied") return;
  const navigateToRoom = () => navigate(channelPath(guildId, channel.id));
  if (chatOnly) {
    if (!channelBarrier(channel, guildId) && can(Permissions.CONNECT, channel)) openVoiceChat(channel);
    return;
  }
  if (!voiceEntryAllowed(guildId) || !canJoinCall(channel)) return navigateToRoom();
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const active = getLocalVoiceState(guildId)?.channel_id === channel.id || useLiveVoice.getState().call?.channelId === channel.id;
  const mention = !stage && getChannelUnreadState(channel.id).mentionCount > 0;
  if (mention || stage && !active && getGuild(guildId)?.features.includes("INTERNAL_EMPLOYEE_ONLY")) {
    openVoiceChat(channel);
    if (stage || active) return;
  } else if (active) return navigateToRoom();

  const request = voiceJoinRequest(channel.id);
  if (!request) {
    if (!mention) navigateToRoom();
    return;
  }
  const focus = stage || mention || !!livingRoomBucket(guildId);
  if (focus && !mention) navigateToRoom();
  const origin = getRoute();
  if (focus && (origin.name !== "channel" || origin.channelId !== channel.id)) return;
  joinVoiceShortcut(() => {
    if (getRoute() !== origin || !sameRow(channel)) return;
    const target = request();
    if (!target) return;
    const background = !!target.source && !focus && !(origin.name === "channel" && origin.channelId === target.source.channel_id);
    return { ...target, background, silentEntrance };
  });
}
