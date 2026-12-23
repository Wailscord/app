import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel, isPrivateChannel } from "@/stores/channel";
import { getGuild } from "@/stores/guild";
import { getStatus } from "@/stores/presence";
import { getRelationship, isBlockedOrIgnored } from "@/stores/relationship";
import { getVoiceState } from "@/stores/voiceState";
import { useLiveVoice } from "@/views/audio/liveVoice";

export function sharedVoice(userId: string) {
  const call = useLiveVoice.getState().call;
  const channel = call?.phase === "connected" && getChannel(call.channelId);
  if (!channel || getLocalVoiceState(channel.guild_id)?.channel_id !== channel.id ||
    getVoiceState(channel.guild_id, userId)?.channel_id !== channel.id) return false;
  if (isPrivateChannel(channel)) return true;
  const guild = getGuild(channel.guild_id);
  return !!guild && !guild.features.includes("COMMUNITY") && guild.member_count != null && guild.member_count < 100;
}

export function visiblePeer(userId: string) {
  const status = getStatus(userId);
  return status !== "offline" && status !== "invisible" && !isBlockedOrIgnored(userId) && !getRelationship(userId)?.is_spam_request;
}
