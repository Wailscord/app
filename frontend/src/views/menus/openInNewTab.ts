import { useState } from "react";
import type { MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, viewPath } from "@/router";
import { canOpenChannelTab, openTab, useChannelTabs } from "@/router/channelTabs";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUserStore } from "@/stores/user";

export function useOpenInNewTab(channel: Channel | undefined): MenuEntry | undefined {
  const [owner] = useState(() => ({ account: getCurrentUserId(), session: useUserStore.getState().authSession, channel }));
  const available = () => !!channel && useChannelTabs.getState().treatment !== 0 && !!owner.account && !!owner.session &&
    owner.account === getCurrentUserId() && owner.session === useUserStore.getState().authSession &&
    owner.channel === channel && getChannel(channel.id) === channel && channel.type !== ChannelType.GUILD_CATEGORY &&
    !(channel.type === ChannelType.GROUP_DM && channel.application_id != null) && canOpenChannelTab(channel);
  useChannelTabs(available);
  useRelationshipStore(available);
  const allowed = useAccess(available);
  if (!channel || !allowed) return;
  return {
    type: "item", id: "open-in-new-tab", label: t("5Qo0S6"), action: () => {
      if (available()) openTab(viewPath(channelPath(channel.guild_id ?? null, channel.id)), { background: true });
    },
  };
}
