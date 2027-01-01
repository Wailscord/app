import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { parseMessage } from "@/markdown";
import { emit, getChannel, getMessage, useGuildStore, useUserStore } from "@/stores";
import { useTemplateLinks, watchTemplateLink } from "@/stores/actions/guildTemplates";
import { DiscordService } from "@/platform/native";
import { useEventStore } from "@/stores/events";
import { useLurkingStore } from "@/stores/lurking";
import { Permissions } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { MessageFlags } from "../constants";
import { messageLinks, type SocialLink } from "../message/markup";
import { MessageAccessories } from "./MessageAccessories";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, AppService: {}, proxied: (url: string) => url }));
const users = ["Me", "Author", "Robin"].map((username, index) => ({
  id: String(index + 1), username, discriminator: "0", avatar: null, global_name: null,
}));
const chat: Channel = { id: "11", guild_id: "10", type: ChannelType.GUILD_TEXT };
const room = { id: "12", guild_id: "10", name: "Movie night", type: ChannelType.GUILD_VOICE };
const stage = { ...room, id: "13", name: "Town Hall", type: ChannelType.GUILD_STAGE_VOICE };
const channelLink = { guildId: "10", channelId: "12" };
const profileLink = { userId: "3" };
const message: Message = {
  id: "1500000000000000000", type: 0, author: users[1], channel_id: "11", guild_id: "10", timestamp: "2026-03-21T19:58:00Z",
  content: "https://discord.com/users/3 https://discord.com/channels/10/12 https://discord.com/channels/10/13",
  attachments: [], embeds: [], tts: false, edited_timestamp: null, pinned: false, mentions: [], mention_roles: [], mention_everyone: false,
};
function ready(flags = 0) {
  emit("READY", { user: users[0], users: users.slice(1), session_id: "s", auth_session_id_hash: "account",
    cached_messages: { [chat.id]: [{ ...message, flags }] }, guilds: [{
      id: "10", name: "Kitchen", owner_id: "4", joined_at: message.timestamp, channels: [chat, room, stage], features: [],
      members: users.map(({ id }) => ({ user_id: id, roles: [], flags: 0 })),
      roles: [{ id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.READ_MESSAGE_HISTORY) }],
    }] });
  for (const store of [useGuildStore, useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
}
beforeEach(() => ready());
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of [useGuildStore, useUserStore, useLurkingStore]) Object.assign(store.getInitialState(), store.getState());
});
function links(text: string) { return messageLinks(parseMessage(text), true).socialLinks; }
function render(socialLinks: SocialLink[], options: { forwarded?: boolean; preview?: boolean; isEditing?: boolean; spoilerEmbeds?: boolean } = {},
  source: Message | undefined = getMessage(chat.id, message.id)) {
  const channel = getChannel(chat.id);
  assert(channel && source);
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={source} socialLinks={socialLinks}
    spoilerEmbeds={false} {...options} forwarded={options.forwarded ? message : undefined} onStickerMenu={vi.fn()} />);
}

test("deduplicates host aliases, preserves first occurrences, and skips wishlists, message jumps and DMs", () => {
  expect(links("discord.com/users/3 https://ptb.discord.com/users/3/ https://discordapp.com/channels/10/12?foo=1 " +
    "https://discord.com/users/7?tab=wishlist https://discord.com/channels/@me/8 https://discord.com/channels/10/12/14 " +
    "[Host](https://canary.discord.com/users/9)")).toEqual([profileLink, channelLink, { userId: "9" }]);
  expect(links("[https://discord.com/users/8](https://canary.discord.com/users/9)")).toBeUndefined();
  expect(links("https://discord.com/users/7?tab=wishlist&tab=about")).toEqual([{ userId: "7" }]);
  expect(links("https://discord.com/activities/3 https://discord.com/users/3")).toBeUndefined();
  const many = Array.from({ length: 10 }, (_, i) => `https://discord.com/users/${i + 1}`);
  expect(links(["https://discord.com/channels/10/12", ...many].join(" "))).toEqual([
    channelLink, ...many.slice(0, 9).map((_, i) => ({ userId: String(i + 1) })),
  ]);
});

test("never promotes code, suppressed links, disguised hosts, rewritten paths or malformed IDs", () => {
  for (const link of ["`https://discord.com/users/5`", "<https://discord.com/users/5>", "https://discord.com.evil.example/users/5",
    "https://user@discord.com/users/5", "https://discord.com:9191/users/5", "https://discord.com/users/8/../5",
    "https://discord.com/users/01", "https://discord.com/users/18446744073709551616", "https://discord.com/channels/10/12/",
    "https://discord.com/channels/10/0", "https://discord.com/channels/0/12", "https://discord.com/channels/10/12/threads/14"]) {
    expect(links(link), link).toBeUndefined();
  }
});

test("template aliases share one card and the same ten-link limit, never code, suppressed or normalized paths", () => {
  expect(links("discord.new/Club-1 https://canary.discord.com/template/Club-1/?a=b [Layout](https://discordapp.com/template/garden)"))
    .toEqual([{ template: "Club-1" }, { template: "garden" }]);
  expect(links("`https://discord.new/garden` <https://discord.com/template/Club-1> https://discord.new/x/../y " +
    "https://discord.new/q/ https://discord.new.evil.example/a https://discord.new/a_b https://discord.com/template/a/b")).toBeUndefined();
  const many = Array.from({ length: 10 }, (_, i) => `discord.new/Club-${i}`);
  expect(links([...many, "discord.new/extra", "discord.com/users/3"].join(" "))).toEqual(many.map((_, i) => ({ template: `Club-${i}` })));
  expect(messageLinks(parseMessage("||discord.new/garden||"), true).spoiler).toBe(true);
});

test("only a resolved template offers a review and the preview action never creates a server", async () => {
  const code = "garden", cards = [{ template: code }, { template: "expired" }];
  const request = vi.mocked(DiscordService.request);
  request.mockResolvedValueOnce({ status: 200, body: { code, name: "Pixel Garden", usage_count: 7, serialized_source_guild: { channels: [], roles: [] } } })
    .mockResolvedValueOnce({ status: 404, body: {} });
  expect(render(cards)).toContain("Loading server template");
  for (const card of cards) watchTemplateLink(card.template, () => true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  Object.assign(useTemplateLinks.getInitialState(), useTemplateLinks.getState());
  const html = render(cards);
  expect(html).toContain("Pixel Garden");
  expect(html).toContain("people used this template");
  expect(html).toContain("Invalid server template");
  expect(html.match(/View Template/g)).toHaveLength(1);
  expect(render(cards, { spoilerEmbeds: true })).not.toContain("Pixel Garden");
  expect(render(cards, { forwarded: true })).not.toContain("View Template");
  expect(request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET"]);
});
test("only vocal rooms in their actual guild offer a connection, and both ends must remain readable", () => {
  const html = render([channelLink, { guildId: "10", channelId: "13" }]);
  expect(html).toContain("Movie night");
  expect(html).toContain("Join Voice");
  expect(html).toContain("Join Stage");
  expect(render([{ ...channelLink, guildId: "20" }, { guildId: "10", channelId: "11" }])).not.toContain("roomLinkCard");
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ type: 1, id: "1", allow: "0", deny: String(Permissions.CONNECT) }] });
  expect(render([channelLink])).not.toContain("Movie night");
  const retained = getMessage(chat.id, message.id);
  assert(retained);
  emit("CHANNEL_UPDATE", { ...chat, permission_overwrites: [{ type: 1, id: "1", allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  expect(render([profileLink, { guildId: "10", channelId: "13" }], {}, retained)).not.toMatch(/Robin|Join Stage/);
});

test("hidden profiles require explicit reveal per relationship, with no permanent bypass for a block", () => {
  expect(render([profileLink])).toContain("View Profile");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "3" });
  expect(render([profileLink])).toContain("You ignored");
  expect(render([profileLink])).not.toContain("up-avatar");
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { safetySettings: { ignoreProfileSpeedbumpDisabled: true } } });
  expect(render([profileLink])).toContain("View Profile");
  emit("RELATIONSHIP_ADD", { type: 2, id: "3", user: users[2] });
  const blocked = render([profileLink]);
  expect(blocked).toContain("You blocked");
  expect(blocked).not.toContain("up-avatar");
  expect(blocked).not.toContain("again");
});

test("spoilers, forwarded and suppressed links, old messages and hidden authors render no live card", () => {
  const parsed = messageLinks(parseMessage(`||${message.content}||`), true);
  expect(parsed.spoiler).toBe(true);
  for (const props of [{ spoilerEmbeds: true }, { forwarded: true }, { isEditing: true }, { preview: true }]) {
    expect(render([channelLink, profileLink], props)).not.toMatch(/Movie night|Robin/);
  }
  const previous = getMessage(chat.id, message.id);
  assert(previous);
  ready(MessageFlags.SUPPRESS_EMBEDS);
  expect(render([channelLink, profileLink])).not.toMatch(/Movie night|Robin/);
  ready();
  expect(render([channelLink, profileLink], {}, previous)).not.toMatch(/Movie night|Robin/);
  useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  expect(render([channelLink, profileLink])).not.toMatch(/Movie night|Robin/);
  useStreamerMode.setState({ enabled: false });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  expect(render([channelLink, profileLink])).not.toMatch(/Movie night|Robin/);
});

test("event links show a card only for an event the viewer can see", () => {
  expect(links("https://discord.com/events/10/20 https://canary.discord.com/events/10/20/30")).toEqual([
    { guildId: "10", eventId: "20" }, { guildId: "10", eventId: "20", occurrenceId: "30" }]);
  const event = { id: "20", guild_id: "10", name: "Movie marathon", status: 1, entity_type: 2, channel_id: room.id,
    scheduled_start_time: "2100-01-01T18:00:00Z", scheduled_end_time: null };
  emit("GUILD_SCHEDULED_EVENT_CREATE", event);
  Object.assign(useEventStore.getInitialState(), useEventStore.getState());
  const html = render([{ guildId: "10", eventId: "20" }]);
  expect(html).toContain("Movie marathon");
  expect(html).toContain("Interested");
  expect(render([{ guildId: "10", eventId: "21" }])).not.toContain("eventInviteCard");
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, channel_id: "99" });
  Object.assign(useEventStore.getInitialState(), useEventStore.getState());
  expect(render([{ guildId: "10", eventId: "20" }])).not.toContain("eventInviteCard");
});
