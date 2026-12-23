import { ChannelType, type Channel } from "@/discord/types";
import type { ClientMessage } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { hasFlag, MessageFlags, MessageType } from "../constants";

const IS_CROSSPOST = 1 << 1;
const UNSUPPORTED = IS_CROSSPOST | MessageFlags.EPHEMERAL | MessageFlags.LOADING | MessageFlags.HAS_SNAPSHOT | MessageFlags.IS_VOICE_MESSAGE;

export function publishState(message: ClientMessage, channel: Channel): "publish" | "published" | null {
  if (channel.type !== ChannelType.GUILD_ANNOUNCEMENT || channel.guild_id == null || channel.id !== message.channel_id) return null;
  if (message.type !== MessageType.DEFAULT && message.type !== MessageType.REPLY) return null;
  if (message.state != null || message.poll != null || message.message_reference?.type === 1 || ((message.flags ?? 0) & UNSUPPORTED) !== 0) return null;
  return hasFlag(message.flags, MessageFlags.CROSSPOSTED) ? "published" : "publish";
}

export function publishPermissions(own: boolean): bigint {
  return Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | (own ? 0n : Permissions.MANAGE_MESSAGES);
}
