import { messageGiftCodes } from "@/markdown/gifts";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { MessageFlags } from "@/views/chat/constants";
import { GIFT_APPLICATION_ID, type GiftPreview } from "../fixtures/gifts";
import { ME } from "../fixtures/users";
import { channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { fail, ok, q1, type Route } from "./core";
import { giftCodeProduct, purchasedGiftPreview } from "./purchasedGifts";

const unknown = () => fail(404, 10038, "Unknown gift code");
const hidden = MessageFlags.SUPPRESS_EMBEDS | MessageFlags.EPHEMERAL | MessageFlags.HIDDEN_SUSPENDED_USER | MessageFlags.HAS_SNAPSHOT;

function hasGiftSource(state: MockState, channelId: unknown, gift: GiftPreview) {
  if (!snowflake(channelId)) return false;
  const channel = state.channels.get(channelId);
  if (!channel || channel.id !== channelId) return false;
  const dm = channel.type === 1 || channel.type === 3;
  const guild = state.guildOf.get(channelId);
  if (dm) {
    if (!state.privateChannels.includes(channel) || channel.is_spam || channel.is_message_request || !channel.recipient_ids?.length) return false;
  } else {
    if (!guild || guild.id !== channel.guild_id || !guild.members.some((member) => member.user_id === ME.id)) return false;
    const thread = channel.thread_metadata ? channel : undefined;
    const parent = thread ? state.channels.get(thread.parent_id ?? "") : channel;
    if (!parent || parent.guild_id !== guild.id ||
      !hasPermission(channelPermissions(state)(parent, thread), Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY)) return false;
  }
  return state.messages.get(channelId)?.some((message) => {
    const author = message.author;
    if (message.channel_id !== channelId || message.guild_id !== channel.guild_id || message.webhook_id || author.bot || author.system ||
      (message.flags ?? 0) & hidden || (message.type !== 0 && message.type !== 19 && message.type !== 41) ||
      (message.type === 41 && (author.id !== gift.user.id || message.embeds.length !== 1 || message.embeds[0].type !== "gift"))) return false;
    if (author.id !== ME.id && !(dm ? channel.recipient_ids?.includes(author.id) : guild?.members.some((m) => m.user_id === author.id))) return false;
    if (state.relationships.some((r) => r.user_id === author.id && (r.type === 2 || r.user_ignored))) return false;
    return messageGiftCodes(message)?.includes(gift.code);
  }) ?? false;
}

export function previewGift(state: MockState, code: string, agreement = false) {
  const gift = state.receivedGifts.get(code) ?? purchasedGiftPreview(state, code);
  if (!gift) return unknown();
  const { gift_subscription_agreement, ...preview } = gift;
  return ok({ ...preview, ...giftCodeProduct(gift), ...(agreement && { gift_subscription_agreement }) });
}

export const giftRedemptionRoutes: Route[] = [
  { method: "POST", pattern: /^\/billing\/gift-card\/view$/, handler: ({ body }, state) => {
    const card = typeof body.pin === "string" && state.paymentEnrollment.giftCards.get(body.pin);
    if (!card) return fail(400, 50035, "Invalid gift card");
    return card.redeemed ? fail(400, 590009, "Gift card already redeemed") : ok({ amount: card.amount, currency: card.currency });
  } },
  { method: "GET", pattern: /^\/entitlements\/gift-codes\/([^/]+)$/, handler: (req, state) => {
    const [code] = req.params;
    const agreement = q1(req, "with_gift_subscription_agreement");
    if (agreement !== "true" && agreement !== "false") return unknown();
    return previewGift(state, code, agreement === "true");
  } },
  { method: "POST", pattern: /^\/entitlements\/gift-codes\/([^/]+)\/redeem$/, handler: ({ params: [code], body, query }, state) => {
    if (body.gateway_checkout_context !== null || Object.keys(query).length ||
      Object.keys(body).some((key) => key !== "channel_id" && key !== "gateway_checkout_context")) {
      return fail(400, 50035, "Invalid gift redemption.");
    }
    const gift = state.receivedGifts.get(code) ?? purchasedGiftPreview(state, code);
    if (!gift || gift.promotion || Date.parse(gift.expires_at) <= Date.now()) return unknown();
    if (body.channel_id !== null && !hasGiftSource(state, body.channel_id, gift)) return fail(403, 50001, "Missing Access");
    if (!ME.verified) return fail(403, 40002, "Verify your account.");
    if (gift.redeemed) return fail(400, 50051, "Already redeemed");
    if (gift.uses >= gift.max_uses || code === "DEAD1234GIFT") return fail(400, 50050, "Already claimed");
    if (gift.user.id === ME.id && (gift.flags & 4 || gift.gift_subscription_agreement)) return fail(400, 50054, "Cannot redeem your own gift.");
    if (gift.flags & 2 && (ME.premium || (ME.premium_type ?? 0) > 0)) return fail(400, 100023, "Subscription already active.");
    if (gift.flags & 1) return fail(400, 50035, "Payment source required.");
    gift.uses++;
    gift.redeemed = true;
    return ok({ sku_id: gift.sku_id, application_id: GIFT_APPLICATION_ID, user_id: ME.id });
  } },
];
