import type { MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { closePrivateChannel } from "@/stores/actions";

export function closeDM(channelId: string) {
  void closePrivateChannel(channelId).catch(() => showToast(t("ndXVI5"), { kind: "error" }));
}

export function closeDMEntry(channel: Channel | undefined): MenuEntry[] {
  if (channel?.type !== ChannelType.DM) return [];
  return [{ type: "item", id: "close-dm", label: t("jsvgc3"), action: () => closeDM(channel.id) }];
}
