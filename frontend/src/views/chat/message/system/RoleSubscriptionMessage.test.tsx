import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { greetingLabel, greetingSticker } from "@/discord/greet";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { G } from "@/platform/mock/fixtures/guilds";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { getGuild } from "@/stores/guild";
import { MessageType, REPLYABLE_TYPES } from "../../constants";
import { SystemMessage } from "./SystemMessage";
import { RoleSubscriptionMessage } from "./RoleSubscriptionMessage";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));
const channelId = G.lounge.ch.general;
const channel: Channel = { id: channelId, guild_id: G.lounge.id, type: ChannelType.GUILD_TEXT };
const subscriptionData = { role_subscription_listing_id: "77", tier_name: "Supporter", total_months_subscribed: 1, is_renewal: false };
const message: Message = {
  id: "8388608", channel_id: channelId, guild_id: G.lounge.id,
  author: { id: "4194304", username: "subscriber", global_name: "Subscriber", discriminator: "0", avatar: null },
  type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, content: "", mentions: [], timestamp: "2026-12-17T10:00:00.000Z",
  edited_timestamp: null, tts: false, mention_everyone: false, mention_roles: [], attachments: [], embeds: [], pinned: false,
  role_subscription_data: subscriptionData,
};

beforeEach(() => emit("READY", buildSnapshot(createState())));
afterEach(() => emit("LOGOUT", {}));

function purchaseRow(notification: Message["purchase_notification"], guildId = channel.guild_id) {
  return renderToStaticMarkup(<SystemMessage message={{ ...message, type: MessageType.PURCHASE_NOTIFICATION, role_subscription_data: undefined,
    guild_id: guildId, purchase_notification: notification }} channel={channel} compact />);
}

test("a server product notice links to its own guild and has no subscription greeting or reply action", () => {
  const html = purchaseRow({ type: 0, guild_product_purchase: { listing_id: "77", product_name: "Studio <Pack>" } });
  expect(html.replaceAll(/<[^>]+>/g, "")).toContain("Subscriber has purchased Studio &lt;Pack&gt;!");
  expect(html).toContain(`href="/channels/${G.lounge.id}/shop/77"`);
  expect(html).toContain("compactSystemMessage");
  expect(html).toContain("Thank you,");
  expect(html).not.toContain("roleSubscriptionWelcome\"");
  expect(REPLYABLE_TYPES.has(MessageType.PURCHASE_NOTIFICATION)).toBe(false);
});

test("unknown purchase types and mismatched guilds stay hidden; unavailable listing IDs never become links", () => {
  const product = { product_name: "Old pack", listing_id: "../1" };
  expect(purchaseRow({ type: 1, guild_product_purchase: product })).toBe("");
  expect(purchaseRow({ type: 0 })).toBe("");
  expect(purchaseRow({ type: 0, guild_product_purchase: product }, "999")).toBe("");
  const html = purchaseRow({ type: 0, guild_product_purchase: product });
  expect(html).toContain("Old pack");
  expect(html).not.toContain("/shop/");
});

function row(months: number | undefined, renewal: boolean) {
  return renderToStaticMarkup(<RoleSubscriptionMessage message={{ ...message, role_subscription_data: {
    ...subscriptionData, total_months_subscribed: months, is_renewal: renewal,
  } }} channel={channel} compact={false} />);
}

test.each([0, undefined])("a new subscription with %s months keeps the no-duration full body", (months) => {
  const html = row(months, false);
  expect(html.replaceAll(/<[^>]+>/g, "")).toContain(`Subscriber joined Supporter as a subscriber of ${getGuild(G.lounge.id)?.name}!`);
  expect(html).toContain(`/channels/${G.lounge.id}/role-subscriptions`);
  expect(html).toContain("username clickable");
  expect(html.includes("roleSubscriptionWelcome")).toBe(months === 0);
});

test.each([1, 6])("the full row pluralizes %s months and only gives first-month subscribers a badge", (months) => {
  const html = row(months, false);
  expect(html.replaceAll(/<[^>]+>/g, "")).toContain(`for ${months} ${months === 1 ? "month" : "months"}!`);
  expect(html.includes('class="roleSubscriptionWelcome"')).toBe(months === 1);
});

test.each([0, 1, 6])("renewal copy with %s months uses the renewal action and duration", (months) => {
  const text = row(months, true).replaceAll(/<[^>]+>/g, "");
  expect(text).toContain(months === 0 ? `Subscriber renewed Supporter in their ${getGuild(G.lounge.id)?.name} membership!` : `Subscriber renewed Supporter and has been a subscriber of ${getGuild(G.lounge.id)?.name} for ${months} ${months === 1 ? "month" : "months"}!`);
});

test("malformed role events without subscription data do not render a partial row", () => {
  expect(renderToStaticMarkup(<RoleSubscriptionMessage message={{ ...message, role_subscription_data: undefined }} channel={channel} compact />)).toBe("");
});

test("new and renewal greetings select captured APNGs and labels from both snowflakes", () => {
  expect(greetingSticker(message, "4194304")).toEqual({ id: "781324722394103808", format_type: 2, name: "Cheer" });
  expect(greetingSticker({ ...message, id: "12582911" }, "8388607").id).toBe("781324722394103808");
  expect(greetingLabel(message, "4194304")).toBe("i8o9hX");
  expect(greetingLabel({ ...message, role_subscription_data: { ...subscriptionData, is_renewal: true } }, "4194304")).toBe("9yh+dM");
});
