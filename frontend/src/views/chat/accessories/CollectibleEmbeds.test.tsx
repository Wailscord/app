import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { parseMessage } from "@/markdown";
import { shopItemLink, shopItemURL } from "@/markdown/shopItems";
import { emit, getChannel, getMessage, useChannelStore, useGuildStore, useUserStore } from "@/stores";
import { useCollectibleCards } from "@/stores/collectibleCards";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { messageLinks } from "../message/markup";
import { MessageAccessories } from "./MessageAccessories";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, AppService: {}, proxied: (s: string) => s }));
const url = "https://discord.com/shop?tab=avatar-decorations#itemSkuId=77";
const links = (text: string) => messageLinks(parseMessage(text), true).collectibleLinks;
const stores = [useUserStore, useGuildStore, useChannelStore, useLurkingStore, useMessageStore, useCollectibleCards];
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
});

test("distinct collectible variants and tabs survive canonical link parsing and safe URL regeneration", () => {
  const result = links(`${url} ${url} [item](https://canary.discord.com/shop#itemSkuId=88) discord.com/shop?tab=orbs#itemSkuId=77`);
  expect(result).toEqual([{ skuId: "77", tab: "avatar-decorations" }, { skuId: "88" }, { skuId: "77", tab: "orbs" }]);
  expect(result?.map(shopItemURL)).toEqual([url, "https://discord.com/shop#itemSkuId=88", "https://discord.com/shop?tab=orbs#itemSkuId=77"]);
  for (const tab of ["home", "catalog", "collection-index", "game-shops", "bogus", "orbs&tab=bundles"]) {
    const item = shopItemLink(`/shop?tab=${tab}&source=tracking#itemSkuId=77`);
    assert(item);
    expect(shopItemURL(item)).toBe("https://discord.com/shop#itemSkuId=77");
  }
  expect(links(Array.from({ length: 15 }, (_, i) => `https://discord.com/shop#itemSkuId=${i + 1}`).join(" "))).toHaveLength(10);
});

test("spoilers, unrelated origins, masked labels, code, ambiguous Game Shop targets and malformed hashes", () => {
  expect(messageLinks(parseMessage(`||${url}||`), true).spoiler).toBe(true);
  for (const text of [`<${url}>`, `\`${url}\``, `[${url}](https://example.com)`, `${url}&buy`, `${url}#`,
    url.replace("discord.com", "discord.com.example.org"), url.replace("discord.com", "discord.com:7443"), url.replace("/shop", "/bad/../shop"),
    url.replace("avatar-decorations", "game-shops&applicationId=22&skuId=33"), url.replace("77", "00"), url.replace("77", "18446744073709551616")]) {
    expect(links(text), text).toBeUndefined();
  }
});

function render(channelId: string, spoiler = false, preview = false) {
  const channel = getChannel(channelId), message = getMessage(channelId, "900");
  assert(channel && message);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} preview={preview} spoilerEmbeds={spoiler}
    collectibleLinks={links(url)} onStickerMenu={vi.fn()} />);
}

test("only active, readable DMs and groups show a shared variant; restricted requests, guilds and spoilers never display the item", () => {
  const author = { id: "2", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
  const cached_messages = Object.fromEntries(["21", "22", "23", "31"].map((channel_id) => [channel_id, [{ id: "900", type: 0, author, channel_id,
    content: url, edited_timestamp: null, timestamp: "2026-03-04T20:00:00Z", mentions: [], embeds: [], attachments: [] }]]));
  emit("READY", { user: { ...author, id: "1" }, users: [author], auth_session_id_hash: "account", session_id: "gateway", cached_messages,
    guilds: [{ id: "30", owner_id: "1", channels: [{ id: "31", type: 0, name: "general" }] }],
    private_channels: [{ id: "21", type: 1, recipient_ids: ["2"] }, { id: "22", type: 3, name: "Weekend", recipient_ids: ["2", "3"] },
      { id: "23", type: 1, recipient_ids: ["2"], is_message_request: true }] });
  const amber = { sku_id: "77", name: "Amber", variant_label: "Amber", type: 0, items: [{ type: 0, sku_id: "77" }],
    prices: { 0: { country_prices: { prices: [{ currency: "usd", amount: 490 }] } } } };
  const base = { ...amber, name: "Satellite", sku_id: "76", type: 2000, variants: [{ ...amber, variant_label: "Blue", sku_id: "76" }, amber] };
  const selection = { variantId: "77", product: base, category: { sku_id: "44", name: "Moon", products: [base] } };
  useCollectibleCards.getState().entries.set("77", { selection, expires: Date.now() + 60_000 });
  useCollectibleCards.setState({ owned: new Set<string>() });
  expect(render("21")).toContain("Satellite (Amber)");
  expect(render("22")).toContain("Buy for $4.90");
  expect(render("23")).not.toContain("collectibleEmbed");
  expect(render("31")).not.toContain("collectibleEmbed");
  expect(render("21", true)).toContain("spoilerWarning");
  expect(render("21", true)).not.toContain("Amber");
  expect(render("21", false, true)).not.toContain("collectibleEmbed");
  useCollectibleCards.setState({ owned: new Set(["77"]) });
  expect(render("21")).not.toContain("Buy for");
  expect(render("21")).toContain("Send a gift");
  emit("RELATIONSHIP_ADD", { type: 2, id: author.id, user: author });
  expect(render("21")).not.toContain("collectibleEmbed");
});
