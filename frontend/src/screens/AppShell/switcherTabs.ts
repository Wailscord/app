import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { channelPath, navigate, splitThreadPath } from "@/router";
import { canAddTab, openTab, tabLocation, useChannelTabs } from "@/router/channelTabs";
import { getRelationship, isBlockedOrIgnored, useUserStore } from "@/stores";
import { openPrivateChannel } from "@/stores/actions";
import { getDMChannelId } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { SwitcherItem } from "./switcherResults";

function resultPath(item: SwitcherItem) {
  if (item.kind === "guild") return channelPath(item.id, item.destination);
  if (item.channel) return channelPath(item.channel.guild_id ?? null, item.channel.id);
  if (item.kind !== "action" || item.id === "orbsShop" || item.id === "settings") return;
  const { target } = item;
  if (target?.kind === "page") return target.path;
  if (target?.kind === "guildPage" && target.page !== "linked-roles") return channelPath(target.guildId, target.page, target.itemId);
  if (target?.kind !== "channel") return;
  const { guildId, channelId, threadId, messageId } = target;
  if (guildId && channelId && threadId) return splitThreadPath(guildId, channelId, threadId, messageId);
  return channelPath(guildId, channelId, messageId);
}

export function isTabResult(item: SwitcherItem) {
  if (item.kind === "user" && !item.channel) return true;
  const path = resultPath(item);
  return path != null && tabLocation(path) != null;
}

export async function createSwitcherDM(userId: string, trusted: boolean, newTab: boolean) {
  const { currentUserId, authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  const { activeId: sourceId, treatment } = useChannelTabs.getState();
  function current() {
    const user = useUserStore.getState(), gateway = useLurkingStore.getState();
    const state = useChannelTabs.getState();
    return currentUserId && currentUserId !== userId && currentUserId === user.currentUserId && authSession && authSession === user.authSession
      && gateway.connected && generation === gateway.generation && treatment !== 0 && state.treatment === treatment
      && state.activeId === sourceId && !state.picker && !useRolePreviewStore.getState().byGuild.size
      && !isBlockedOrIgnored(userId) && !getRelationship(userId)?.is_spam_request && !hidePersonalInformation(useStreamerMode.getState());
  }
  if (!trusted || document.hidden || !document.hasFocus() || !current() || getDMChannelId(userId) || (newTab && !canAddTab())) return;
  let id: string;
  try {
    id = await openPrivateChannel(userId, false, "Quickswitcher");
  } catch {
    if (current()) showToast(t("18TrKr"), { kind: "error" });
    return;
  }
  if (!current() || getDMChannelId(userId) !== id) return;
  const path = channelPath(null, id);
  if (newTab) openTab(path, { sourceId });
  else if (tabLocation(path)) navigate(path);
}

export function openSwitcherTab(item: SwitcherItem, trusted: boolean) {
  if (item.kind === "user" && !item.channel) {
    void createSwitcherDM(item.id, trusted, true);
    return;
  }
  const path = resultPath(item);
  if (path) openTab(path);
}
