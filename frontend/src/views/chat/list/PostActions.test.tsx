import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { destination } from "@/markdown/links";
import { emit, getChannel, useChannelStore, useGuildStore, useMemberStore, useUserStore } from "@/stores";
import { channelLink } from "@/stores/channelLinks";
import { dismissMediaPostPrompt } from "@/stores/mediaPosts";
import { messageLink } from "../message/actions";
import { PostActions } from "./PostActions";
import { WelcomeHeader } from "./WelcomeHeader";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (s: string) => s }));
const user = { id: "1", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
const starter: Message = { id: "12", type: 0, channel_id: "12", guild_id: "10", content: "Painted last week", author: user,
  timestamp: "2026-03-04T20:00:00Z", edited_timestamp: null, tts: false, pinned: false, attachments: [], embeds: [],
  mentions: [], mention_roles: [], mention_everyone: false };
const parent = { id: "11", name: "artwork", type: 16, guild_id: "10", default_reaction_emoji: { emoji_name: "heart" },
  permission_overwrites: [{ id: "20", type: 0, allow: "1024", deny: "0" }] };
const thread = { id: "12", name: "Shared mural", type: 11, parent_id: "11", guild_id: "10", owner_id: "1" };
const stores = [useChannelStore, useGuildStore, useMemberStore, useUserStore];
function ready(type: Channel["type"] = ChannelType.GUILD_MEDIA, features = ["ROLE_SUBSCRIPTIONS_ENABLED", "CREATOR_MONETIZABLE"]) {
  emit("READY", { user, auth_session_id_hash: "account", session_id: "session", guilds: [{ id: "10", owner_id: "9", features,
    roles: [{ id: "10", permissions: "68672" }, { id: "20", permissions: "0", tags: { subscription_listing_id: "99" } }],
    members: [{ user, roles: ["20"] }], channels: [{ ...parent, type }], threads: [thread] }],
    private_channels: [{ id: "60", type: 1, recipient_ids: ["2"] }, { id: "61", type: 1, is_message_request: true, recipient_ids: ["3"] }] });
}
function render(first = true) {
  const post = getChannel("12"), parent = getChannel("11");
  assert(post && parent);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<><WelcomeHeader channel={post} /><PostActions post={post} parent={parent} starter={first ? starter : undefined} jump={vi.fn()} /></>);
}
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of stores) Object.assign(store.getInitialState(), store.getState());
});

test("creator channel links round-trip to the starter without changing a copied reply link", () => {
  ready();
  const url = channelLink("12", "10");
  expect(url).toBe("https://discord.com/channels/10/11/threads/12/12");
  assert(url);
  expect(destination(url)).toMatchObject({ guildId: "10", channelId: "11", threadId: "12", messageId: "12" });
  expect(messageLink({ ...starter, id: "13" })).toBe("https://discord.com/channels/10/12/13");
  expect(channelLink("11", "10")).toBe("https://discord.com/channels/10/11");
  ready(ChannelType.GUILD_MEDIA, ["CREATOR_MONETIZABLE_PROVISIONAL"]);
  emit("THREAD_UPDATE", { ...thread, type: ChannelType.MEDIA_THREAD });
  expect(channelLink("12", "10")).toBe(url);
  const media = render();
  expect(media).toContain("Shared mural");
  expect(media).not.toContain("Welcome to #");
  expect(media).not.toContain(">Follow<");
});

test("ordinary forums, media servers without creator access and listed DMs keep their own link", () => {
  ready(ChannelType.GUILD_FORUM);
  expect(channelLink("12", "10")).toBe("https://discord.com/channels/10/12");
  expect(channelLink("60", null)).toBe("https://discord.com/channels/@me/60");
  expect(channelLink("61", null)).toBeUndefined();
  ready(ChannelType.GUILD_MEDIA, []);
  expect(channelLink("12", "10")).toBe("https://discord.com/channels/10/12");
  emit("MESSAGE_CREATE", starter);
  expect(render()).not.toContain("Share this post");
});

test("wrong, removed and denied destinations cannot replace the clipboard", () => {
  ready();
  expect(channelLink("12", "19")).toBeUndefined();
  expect(channelLink("60", "10")).toBeUndefined();
  emit("THREAD_DELETE", thread);
  expect(channelLink("12", "10")).toBeUndefined();
  ready();
  emit("CHANNEL_UPDATE", { ...parent, permission_overwrites: [{ id: "10", type: 0, deny: "1024", allow: "0" }] });
  expect(channelLink("12", "10")).toBeUndefined();
});

test("the prompt is only for a newly authored gated starter and stays dismissed until a new connection", () => {
  ready();
  emit("FORUM_STARTER_MESSAGE", starter);
  emit("MESSAGE_CREATE", { ...starter, author: { ...user, id: "2" } });
  emit("MESSAGE_CREATE", { ...starter, isPushNotification: true });
  emit("MESSAGE_CREATE", { ...starter, id: "13" });
  expect(render()).not.toContain("Share this post");
  emit("MESSAGE_CREATE", starter);
  expect(render()).toContain("Share this post with your community!");
  expect(render(false)).not.toContain("Share this post");
  dismissMediaPostPrompt("12");
  emit("MESSAGE_CREATE", starter);
  expect(render()).not.toContain("Share this post");
  ready();
  expect(render()).not.toContain("Share this post");
  emit("MESSAGE_CREATE", starter);
  expect(render()).toContain("Copy post link");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
  expect(render()).not.toContain("Share this post");
});

test("toolbar offers Follow, Following after membership and Jump To Top when the starter is offscreen", () => {
  ready(ChannelType.GUILD_FORUM);
  expect(render()).toContain("Follow");
  expect(render()).not.toContain("Jump To Top");
  expect(render(false)).toContain("Jump To Top");
  emit("THREAD_UPDATE", { ...thread, member: { user_id: "1", flags: 0 } });
  expect(render()).toContain("Following");
  emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true } });
  expect(render()).not.toContain("Following");
});
