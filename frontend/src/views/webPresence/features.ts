import { useShallow } from "zustand/react/shallow";
import type { Channel } from "@/discord/types";
import type { MessageKey } from "@/i18n";
import type { WebFeature } from "@/stores/actions/webPresence";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";

export const webPagesArticle = "44049845164823", discoverableArticle = "44302319454359";

export const featureText: Record<WebFeature, { title: MessageKey; description: MessageKey; channels: MessageKey }> = {
  channel_summaries: { title: "+ELXr0", description: "uImIFo", channels: "vgmc/d" },
  channel_messages: { title: "HvBP0Z", description: "nHVK4t", channels: "MFxb27" },
};

export function useKnownChannels(ids: readonly string[]): Channel[] {
  const select = useShallow<unknown, Channel[]>(() => ids.map((id) => getChannel(id)).filter((channel) => channel !== undefined));
  return useAccess(() => select(undefined));
}
