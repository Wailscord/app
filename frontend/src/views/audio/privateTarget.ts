import { ChannelType, type Channel } from "@/discord/types";
import type { VoiceIntent } from "@/platform/types";
import { getChannel, isPrivateChannel } from "@/stores/channel";
import { getMessage } from "@/stores/message";
import { shouldAlertCall } from "@/stores/notifications";
import { getCurrentUserId, getUser } from "@/stores/user";
import { useUserGuildSettingsStore } from "@/stores/userGuildSettings";
import { useUserSettingsStore } from "@/stores/userSettings";
import { useVoiceStateStore, type IncomingRing } from "@/stores/voiceState";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { callURL, canJoinCall } from "./calls";

export type PrivateIntent = Exclude<VoiceIntent, "stage">;
export type JoinPhase = "leaving" | "opening" | "submitted";

export function hideIncoming(stream: ReturnType<typeof useStreamerMode.getState>) {
  return hidePersonalInformation(stream) || (stream.enabled && stream.disableNotifications);
}

export function ringingChannel(ring: IncomingRing) {
  if (ring.handled || ring.accountId !== getCurrentUserId()) return;
  const channel = getChannel(ring.channelId);
  if (!channel || !isPrivateChannel(channel)) return;
  const url = callURL(channel.id);
  if (!url) return;
  const message = ring.messageId ? getMessage(channel.id, ring.messageId) : undefined;
  const author = message?.author ?? (channel.type === ChannelType.DM ? getUser(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) : undefined);
  if (shouldAlertCall(channel, author)) return { channel, url };
}

export function privateTarget(channel: Channel, intent: PrivateIntent, ring?: IncomingRing) {
  if (!isPrivateChannel(channel) || channel.guild_id != null || (intent === "accept") !== !!ring) return;
  const { id } = channel;
  const message = useVoiceStateStore.getState().calls.get(id)?.message_id;
  const starting = intent === "start" || intent === "startSilent";
  if (!starting && !message) return;
  if (ring && (ring.channelId !== id || ring.messageId !== message)) return;
  const recipients = dmRecipientIds(channel);
  let created: string | undefined;
  function valid(phase: JoinPhase) {
    const latest = getChannel(id);
    if (!latest || latest.type !== channel.type || latest.application_id !== channel.application_id || !canJoinCall(latest)) return false;
    if (channel !== latest) {
      const now = dmRecipientIds(latest);
      if (now.size !== recipients.size) return false;
      for (const peer of recipients) if (!now.has(peer)) return false;
    }
    const { calls, rings } = useVoiceStateStore.getState();
    const call = calls.get(id);
    if (call?.unavailable) return false;
    if (starting) {
      if (!call) return !created;
      if (phase !== "submitted" || call.incoming || !call.message_id) return false;
      created ??= call.message_id;
      return call.message_id === created;
    }
    if (!call || call.message_id !== message) return false;
    if (!ring) return !call.incoming;
    if (phase === "submitted") return true;
    if (!call.incoming || hideIncoming(useStreamerMode.getState()) || !ringingChannel(ring)) return false;
    if (phase === "leaving") return rings.includes(ring);
    return rings.some(r => r.handled && r.accountId === ring.accountId && r.channelId === id && r.messageId === message);
  }
  return { valid, watch: ring ? watchRingPrivacy : undefined };
}

function watchRingPrivacy(check: () => void) {
  return [useUserSettingsStore.subscribe(check), useUserGuildSettingsStore.subscribe(check), useStreamerMode.subscribe(check)];
}
