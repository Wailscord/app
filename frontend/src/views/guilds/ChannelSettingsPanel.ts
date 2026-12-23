import type { Channel, Guild } from "@/discord/types";

export interface ChannelSettingsPanelProps {
  guild: Guild;
  channel: Channel;
  onState(state: { dirty: boolean; busy: boolean }): void;
}
