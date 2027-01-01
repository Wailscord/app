import type { MenuEntry } from "@/components/common";
import type { Channel } from "@/discord/types";
import { PinIcon } from "@/icons";
import { t } from "@/i18n";
import { getChannel, isPinned, isPrivateChannel } from "@/stores";
import { canPinChannel, setChannelPinned } from "@/stores/actions/pins";
import { report } from "./notifications";

export async function changePin(id: string, pinned: boolean) {
  await setChannelPinned(id, pinned);
  const channel = getChannel(id);
  if (!channel?.guild_id || !channel.name || !canPinChannel(channel) || isPinned(channel) !== pinned) return;
  const status = document.getElementById(`pin-status-${channel.guild_id}`);
  if (status) status.textContent = t(pinned ? "CcNVYB" : "zSYTEX", { channelName: channel.name });
}

export function pinEntry(channel: Channel | undefined): MenuEntry[] {
  if (!channel || !canPinChannel(channel)) return [];
  const dm = isPrivateChannel(channel);
  const pinned = isPinned(channel);
  return [{
    type: "item",
    id: dm ? "pin-dm" : "pin-channel",
    label: dm ? t(pinned ? "vDYmad" : "uKw3A+") : t(pinned ? "M5PWSf" : "RMpwZu"),
    iconLeft: dm ? PinIcon : undefined,
    action: () => report(changePin(channel.id, !pinned)),
  }];
}
