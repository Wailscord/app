import { ChannelType, type Channel } from "@/discord/types";
import { can, getChannel, getCurrentUser, isFriend, isPrivateChannel } from "@/stores";
import { sendMessage } from "@/stores/actions/messages";
import { Permissions } from "@/utils/permissions";
import { MAX_DESTINATIONS, openForwardDM } from "@/views/chat/message/forwardBatch";
import { canForwardTo, type Destination } from "@/views/chat/message/forwarding";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { outgoingContent } from "@/views/composer/content";
import type { EmbedShare } from "./embedSelection";
import type { ShopProduct } from "@/stores/actions/shop";
import type { GameServerShare } from "@/markdown/gameServers";

export interface CollectibleShare { product: ShopProduct; name: string; label: string; url: string; current: () => boolean }
export interface GameServerForward { server: GameServerShare; gameName: string; cover?: string; url: string; current(): boolean }
export type ShareTarget = EmbedShare | CollectibleShare | GameServerForward;

export function embedIssue({ channel }: { channel?: Channel }) {
  if (channel && !isPrivateChannel(channel) && !can(Permissions.EMBED_LINKS, channel)) return "Wr4RIX" as const;
}

export async function sendEmbed(share: ShareTarget, destinations: readonly Destination[], message: string, cancelled: () => boolean) {
  const collectible = "product" in share;
  const server = "server" in share;
  const location = collectible ? "collectibles_shop" : server ? "game_server_shop" : "social_layer_storefront";
  const active = () => !cancelled() && share.current();
  if (!destinations.length || destinations.length > MAX_DESTINATIONS || !active()) return false;
  if (collectible && destinations.some(({ channel }) => channel && !isPrivateChannel(channel))) return false;
  const sent = new Set<string>();
  for (const { channel, user } of destinations) {
    if (!active()) return false;
    const id = channel?.id ?? (user && await openForwardDM(user.id));
    if (!id || !active() || sent.has(id)) return false;
    const target = getChannel(id);
    if (!target || collectible && !isPrivateChannel(target) || !canForwardTo(target) || embedIssue({ channel: target })) return false;
    if (user && (target.type !== ChannelType.DM || (target.recipient_ids?.[0] ?? target.recipients?.[0]?.id) !== user.id ||
      (!channel && !isFriend(user.id)))) return false;
    const text = server && !message ? share.url : `${share.url}\n\n${outgoingContent(message, target.guild_id ?? null, { channelId: id })}`;
    if (text.length > messageLengthLimit(getCurrentUser()?.premium_type)) return false;
    if (!await sendMessage(id, text, { location, optimistic: false })) return false;
    sent.add(id);
  }
  return active();
}
