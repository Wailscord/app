import { ChannelType, type Channel, type User } from "@/discord/types";
import { getChannel } from "../channel";
import { isFriend } from "../relationship";
import { getCurrentUserId } from "../user";
import { useVoiceStateStore } from "../voiceState";
import { api } from "./messages";

function activeCall(channelId: string) {
  const call = useVoiceStateStore.getState().calls.get(channelId);
  return call?.message_id != null && !call.unavailable ? call : undefined;
}

export function canRing(user: User, channel: Channel | undefined): boolean {
  return (channel?.type === ChannelType.DM || channel?.type === ChannelType.GROUP_DM) &&
    user.id !== getCurrentUserId() && !user.bot && !user.system && isFriend(user.id) && activeCall(channel.id) != null;
}

export async function ringUsers(channelId: string, recipients: readonly string[], analytics_location: "dm_invite" | "user_context_menu"): Promise<void> {
  if (recipients.length && getChannel(channelId) && activeCall(channelId)) {
    await api("POST", `/channels/${channelId}/call/ring`, { recipients, analytics_location });
  }
}

export async function isRingable(channelId: string): Promise<boolean> {
  return (await api<{ ringable?: boolean }>("GET", `/channels/${channelId}/call`)).ringable === true;
}

export async function stopRinging(channelId: string, recipients: readonly string[]): Promise<void> {
  await api("POST", `/channels/${channelId}/call/stop-ringing`, { recipients });
}
