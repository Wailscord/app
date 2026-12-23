import { useGuildChannels } from "@/stores";
import { canSendAlerts } from "@/stores/actions/guildSafety";
import { canSetSystemChannel } from "@/stores/actions/guildSettings";

export function useCommunityChannels(id: string) {
  const channels = useGuildChannels(id);
  return channels.filter((channel) => canSetSystemChannel(id, channel))
    .map((channel) => ({ value: channel.id, label: `#${channel.name || channel.id}`, alerts: canSendAlerts(id, channel) }));
}
