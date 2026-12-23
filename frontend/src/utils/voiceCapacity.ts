import { ChannelType, type Channel, type Guild, type VoiceState } from "@/discord/types";
import { hasPermission, Permissions } from "./permissions";

export function voiceChannelFull(guild: Guild, channel: Channel, states: readonly VoiceState[], permissions: bigint) {
  const canOverride = hasPermission(permissions, Permissions.MOVE_MEMBERS | Permissions.CONNECT);
  const limit = channel.user_limit ?? 0;
  if (!canOverride && limit > 0 && states.length >= limit) return true;
  if (channel.type === ChannelType.GUILD_STAGE_VOICE) {
    const max = guild.max_stage_video_channel_users ?? 0;
    return max > 0 && states.length >= max && states.some((v) => v.self_video || v.self_stream);
  }
  const max = guild.max_video_channel_users ?? 0;
  return max > 0 && states.length >= max + Number(canOverride) && states.some((v) => v.self_video);
}
