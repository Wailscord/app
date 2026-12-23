import { ChannelType, type Channel } from "@/discord/types";
import { getRoute } from "@/router";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { useDraftStore } from "@/stores/local";
import { useLurkingStore } from "@/stores/lurking";
import { isFriend, useRelationshipStore } from "@/stores/relationship";
import { getSelectedChannelId } from "@/stores/selected";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { canForwardTo } from "@/views/chat/message/forwarding";
import { useSettingsModal } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { GiftPanel } from "./giftSale";

const blockPurchases = "2026-03-block-purchases";
const blocked = murmurhash3(blockPurchases);
const provisional = 1 << 23;

export function giftRecipient(channel: Channel) {
  if (channel.type !== ChannelType.DM || (channel.recipient_ids ?? channel.recipients)?.length !== 1) return;
  const id = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  if (!snowflake(id) || channel.recipients?.length && (channel.recipients.length !== 1 || channel.recipients[0].id !== id)) return;
  const user = getUser(id) ?? channel.recipients?.[0];
  if (user?.id === id && !user.bot && !user.system && !((user.flags ?? 0) & provisional)) return user;
}
function eligibleBuyer() {
  const me = getCurrentUser();
  return me && !((me.flags ?? 0) & provisional) ? me : undefined;
}
function giftPurchasesAllowed() {
  return !hidePersonalInformation(useStreamerMode.getState()) && getUserExperimentBucket(blocked) !== 1;
}
function available(channel: Channel) {
  return !!eligibleBuyer() && canForwardTo(channel) && (channel.type !== ChannelType.DM || !!giftRecipient(channel));
}
export function useGiftEnabled(channel: Channel) {
  const enabled = useAccess(() => available(channel));
  const allowed = useRelationshipStore(() => channel.type !== ChannelType.DM || canForwardTo(channel));
  const hidden = useStreamerMode(hidePersonalInformation);
  const connected = useLurkingStore((state) => state.connected);
  const treatment = useExperimentBucket(blockPurchases);
  return connected && enabled && allowed && !hidden && treatment !== 1;
}

export function giftPanel(channel: Channel, open: () => boolean, sidekick?: string) {
  const { drafts } = useDraftStore.getState();
  const recipientId = giftRecipient(channel)?.id;
  const selected = sidekick == null ? channel.id : getSelectedChannelId();
  const current = () => {
    const now = getChannel(channel.id);
    return open() && !!now && now.type === channel.type && now.guild_id === channel.guild_id && getSelectedChannelId() === selected &&
      (sidekick == null || recipientId === sidekick && isFriend(sidekick)) &&
      useDraftStore.getState().drafts === drafts && giftRecipient(now)?.id === recipientId && available(now) && giftPurchasesAllowed();
  };
  if (!current() || !useLurkingStore.getState().connected) return;
  return { ...privatePanelSession(current), channelId: channel.id, recipientId };
}

export function storeGiftPanel(open: () => boolean): GiftPanel | undefined {
  const route = getRoute();
  const { connected, sessionId } = useLurkingStore.getState();
  const available = () => !!eligibleBuyer()?.verified && giftPurchasesAllowed() && !useSettingsModal.getState().open;
  if (route.name !== "store" || !connected || !sessionId || !useUserStore.getState().authSession || !available()) return;
  return privatePanelSession(() => open() && getRoute() === route && available());
}
