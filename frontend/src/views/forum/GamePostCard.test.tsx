import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { emit, getChannel, useChannelStore, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import { usePresenceStore } from "@/stores/presence";
import { sf } from "@/platform/mock/util";
import { GamePostCard } from "./GamePostCard";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (s: string) => s }));
vi.mock("@/views/menus", () => ({ ChannelContextMenu: () => null }));
vi.mock("@/views/uiState", () => ({ useChatSidePanel: () => undefined, useUIState: {} }));
const user = { id: "1", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
const stores = [useChannelStore, useGuildStore, useMemberStore, useUserStore, usePresenceStore];
const syncInitialState = () => { for (const store of stores) Object.assign(store.getInitialState(), store.getState()); };

function render(ago: number, starter: Partial<Message>, gallery: boolean) {
  const id = sf(Date.now() - ago, 1);
  const post = { id, name: "Moonberry co-op", type: 11, parent_id: "11", guild_id: "10", owner_id: "1", message_count: 2 };
  emit("READY", { user: { ...user, id: "9", username: "me" }, users: [user], session_id: "s", private_channels: [], guilds: [{ id: "10", owner_id: "9", roles: [{ id: "10", permissions: "68672" }],
    members: [{ user, roles: [] }], channels: [{ id: "11", name: "lfg", type: 15, guild_id: "10", flags: 1 << 22 }], threads: [post] }] });
  emit("PRESENCE_UPDATE", { guild_id: "10", user: { id: "1" }, status: "online", client_status: { desktop: "online" }, activities: [{ type: 0,
    name: "Moonberry", details: "Harvest run", application_id: "44", party: { id: "p", size: [5, 6] } }] });
  syncInitialState();
  const channel = getChannel(id), parent = getChannel("11");
  assert(channel && parent);
  const message = { id, type: 0, channel_id: id, content: "Two seats left", author: user, attachments: [], embeds: [], mentions: [], ...starter } as unknown as Message;
  return renderToStaticMarkup(<GamePostCard post={channel} parent={parent} preview={message} gallery={gallery} />);
}

afterEach(() => { emit("LOGOUT", null); syncInitialState(); });
const invite = { application: { id: "44", name: "Moonberry" }, activity: { type: 1, party_id: "p" } } as Partial<Message>;

test("the list shows a live party beside the post with a three-avatar version for narrow lists", () => {
  const html = render(5 * 60_000, invite, false);
  expect(html).toContain("Posted 5m ago");
  expect(html).toContain("Harvest run");
  expect(html).toMatch(/gamePostCompact.*\+3</);
  expect(render(5 * 60_000, invite, true)).not.toContain("gamePostCompact");
});

test("an expired party says so, and old posts stop counting days", () => {
  const html = render(40 * 86_400_000, invite, false);
  expect(html).toContain("Activity has ended");
  expect(html).toContain("Posted &gt;30d ago");
});

test("a post without a party shows its picture in the list", () => {
  const attachments = [{ id: "5", filename: "farm.png", content_type: "image/png", size: 1, url: "https://cdn.test/farm.png", proxy_url: "https://media.test/farm.png", width: 90, height: 90 }];
  expect(render(60_000, { attachments } as Partial<Message>, false)).toContain("https://media.test/farm.png");
});
