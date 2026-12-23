import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChannelType, type Channel, type Message, type User } from "@/discord/types";
import { emit, getChannel, useGuildStore, useMemberStore, useRelationshipStore, useUserStore } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { ThreadRow } from "@/views/threads/ThreadRow";
import { MessageFlags, MessageType } from "../constants";
import { ReplyLine } from "./Reply";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const speaker: User = { id: "2", username: "speaker", global_name: "Speaker", discriminator: "0", avatar: null };
const viewer: User = { ...speaker, id: "1", username: "viewer", global_name: "Viewer" };
const threadId = "112";
let sequence = 0;

function message(patch: Partial<Message> = {}): Message {
  return {
    id: String(1000 + sequence++), channel_id: threadId, guild_id: "100", author: speaker, type: 0,
    content: "", timestamp: "2026-12-15T20:00:00.000Z", edited_timestamp: null, tts: false,
    mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false, ...patch,
  };
}

function channel(): Channel {
  const value = getChannel(threadId);
  assert(value);
  return value;
}

function threadPreview(source: Message) {
  emit("MESSAGE_CREATE", source);
  return renderToStaticMarkup(<ThreadRow thread={channel()} open={vi.fn()} />);
}

function replyPreview(source: Message | null | undefined, compact = false, referenceId = source?.id ?? "999") {
  const reply = message({ author: viewer, type: MessageType.REPLY, content: "Reply",
    referenced_message: source, message_reference: { channel_id: threadId, message_id: referenceId } });
  return renderToStaticMarkup(<ReplyLine message={reply} channel={channel()} compact={compact} />);
}

function text(markup: string) {
  return markup.replaceAll(/<[^>]+>/g, "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}

beforeEach(() => {
  sequence = 0;
  emit("READY", { user: viewer, users: [speaker], guilds: [{ id: "100", name: "Preview Guild", owner_id: "99",
    roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) }],
    members: [{ user: viewer, roles: [] }, { user: speaker, roles: [] }],
    channels: [{ id: "110", type: ChannelType.GUILD_TEXT }],
    threads: [{ id: threadId, guild_id: "100", parent_id: "110", type: ChannelType.PUBLIC_THREAD, name: "Preview thread", owner_id: speaker.id,
      thread_metadata: { archived: false, locked: false, auto_archive_duration: 1440, archive_timestamp: "2026-12-15T20:00:00.000Z" } }],
  }] });
  for (const store of [useUserStore, useMemberStore, useGuildStore, useRelationshipStore]) {
    Object.assign(store.getInitialState(), store.getState());
  }
});
afterEach(() => emit("LOGOUT", null));

const command = { id: "500", type: 2, name: "ping", user: viewer };
const sticker = { id: "501", name: "hello", format_type: 1 };

test.each<{ name: string; patch: Partial<Message>; label: string }>([
  { name: "empty system event", patch: { type: MessageType.RECIPIENT_ADD }, label: "Click to see attachment" },
  { name: "pinned notice", patch: { type: MessageType.CHANNEL_PINNED_MESSAGE, content: "Not the preview" }, label: "Message pinned." },
  { name: "empty command", patch: { interaction: command }, label: "Click to see command" },
  { name: "voice message", patch: { flags: MessageFlags.IS_VOICE_MESSAGE }, label: "Click to see voice message" },
  { name: "command over voice", patch: { interaction: command, flags: MessageFlags.IS_VOICE_MESSAGE }, label: "Click to see command" },
  { name: "sticker over command", patch: { interaction: command, flags: MessageFlags.IS_VOICE_MESSAGE, sticker_items: [sticker] }, label: "Click to see sticker" },
  { name: "original sticker payload", patch: { stickers: [sticker] }, label: "Click to see sticker" },
  { name: "card body", patch: { flags: MessageFlags.IS_COMPONENTS_V2, components: [{ type: 10, content: "CARD_BODY_SECRET" }] }, label: "Click to see message" },
  { name: "embedded card", patch: { embeds: [{ type: "components", components: [{ type: 10, content: "CARD_BODY_SECRET" }] }] }, label: "Click to see message" },
  { name: "poll question", patch: { poll: { question: { text: "Which release?" }, answers: [], expiry: null, allow_multiselect: false, layout_type: 1 } }, label: "Which release?" },
])("thread and reply previews match desktop fallback precedence: $name", ({ patch, label }) => {
  const source = message(patch);
  for (const html of [threadPreview(source), replyPreview(source)]) {
    expect(text(html)).toContain(label);
    expect(html).not.toContain("CARD_BODY_SECRET");
    expect(html).not.toContain("Not the preview");
  }
});

test("text commands retain their text and a trailing command indicator", () => {
  const source = message({ content: "Ping complete", interaction: command });
  const thread = threadPreview(source);
  const reply = replyPreview(source);
  expect(text(thread)).toContain("Ping complete");
  expect(text(reply)).toContain("Ping complete");
  expect(thread).toContain('class="threadMediaIcon"');
  expect(reply).toContain('class="repliedTextContentTrailingIcon"');
  expect(text(reply)).not.toContain("Click to see command");
});

test("forwarded media stays collapsed in thread rows but its text is visible in reply context", () => {
  const source = message({ flags: MessageFlags.HAS_SNAPSHOT, message_reference: { type: 1, channel_id: "110", message_id: "900" },
    message_snapshots: [{ message: { content: "Forwarded voice note", flags: MessageFlags.IS_VOICE_MESSAGE } }] });
  const thread = threadPreview(source);
  const reply = replyPreview(source);
  expect(text(thread)).toContain("Click to see voice message");
  expect(thread).not.toContain("Forwarded voice note");
  expect(text(reply)).toContain("Forwarded voice note");
  expect(text(reply)).not.toContain("Click to see voice message");
  expect(thread).toContain('class="threadLeadingIcon"');
  expect(reply).toContain('class="repliedTextContentLeadingIcon"');
});

test.each(["blocked", "ignored"])("%s previews keep the author visible without disclosing message, snapshot or poll text", (reason) => {
  emit("RELATIONSHIP_ADD", { id: speaker.id, type: reason === "blocked" ? 2 : 1, user: speaker, user_ignored: reason === "ignored" });
  const source = message({ content: "PRIVATE_MESSAGE_SECRET",
    message_reference: { type: 1, channel_id: "110", message_id: "900" },
    message_snapshots: [{ message: { content: "PRIVATE_SNAPSHOT_SECRET", flags: MessageFlags.IS_VOICE_MESSAGE } }],
    poll: { question: { text: "PRIVATE_POLL_SECRET" }, answers: [], expiry: null, allow_multiselect: false, layout_type: 1 } });
  for (const html of [threadPreview(source), replyPreview(source)]) {
    expect(text(html)).toContain("Speaker");
    expect(text(html)).toContain(reason === "blocked" ? "Blocked message" : "Ignored message");
    expect(html).not.toContain("PRIVATE_MESSAGE_SECRET");
    expect(html).not.toContain("PRIVATE_SNAPSHOT_SECRET");
    expect(html).not.toContain("PRIVATE_POLL_SECRET");
  }
});

test.each([false, true])("suspended source metadata stays hidden, including forwarded=%s", (forwarded) => {
  const hidden = { flags: MessageFlags.HIDDEN_SUSPENDED_USER, content: "SUSPENDED_SECRET" };
  const source = message(forwarded ? { message_reference: { type: 1, channel_id: "110", message_id: "900" }, message_snapshots: [{ message: hidden }] } : hidden);
  for (const html of [threadPreview(source), replyPreview(source)]) {
    expect(html).not.toContain("SUSPENDED_SECRET");
    expect(html).not.toContain("Speaker");
  }
});

test.each([
  { name: "short title", title: "Next release", expected: "Next release" },
  { name: "50 UTF-16 units", title: "12345678901234567890123456789012345678901234567890", expected: "12345678901234567890123456789012345678901234567890" },
  { name: "51 UTF-16 units", title: "123456789012345678901234567890123456789012345678901", expected: "1234567890123456789012345678901234567890123456789…" },
  { name: "surrogate pair at the cutoff", title: "123456789012345678901234567890123456789012345678😀 extra", expected: "123456789012345678901234567890123456789012345678😀…" },
  { name: "trailing dots", title: "123456789012345678901234567890123456789012345678..rest", expected: "123456789012345678901234567890123456789012345678…" },
])("closed poll summaries preserve the desktop title limit: $name", ({ title, expected }) => {
  const source = message({ type: MessageType.POLL_RESULT, embeds: [{ fields: [{ name: "poll_question_text", value: title }] }] });
  const thread = threadPreview(source);
  const reply = replyPreview(source);
  for (const html of [thread, reply]) {
    expect(text(html)).toContain(`Speaker's poll ${expected} has closed`);
    expect(html).not.toContain("Click to see attachment");
  }
  expect(text(reply).split("Speaker")).toHaveLength(2);
  expect(reply).not.toContain('class="replyAvatar"');
  expect(reply).toContain('class="replySystemIcon"');
  expect(replyPreview(source, true)).not.toContain('class="replySystemIcon"');
});

test.each<{ name: string; patch: Partial<Message>; expected: string; systemIcon: boolean }>([
  { name: "member joins", patch: { type: MessageType.USER_JOIN }, expected: "Speaker just slid into the server.", systemIcon: true },
  { name: "app joins", patch: { type: MessageType.USER_JOIN, author: { ...speaker, bot: true } }, expected: "Speaker was added to the server.", systemIcon: true },
  { name: "app inviter", patch: { type: MessageType.USER_JOIN, author: { ...speaker, bot: true }, actor: viewer }, expected: "Viewer has added Speaker to the server.", systemIcon: true },
  { name: "server product", patch: { type: MessageType.PURCHASE_NOTIFICATION, purchase_notification: { type: 0, guild_product_purchase: { product_name: "Studio Pack" } } }, expected: "Speaker has purchased Studio Pack!", systemIcon: false },
  { name: "new subscription", patch: { type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, role_subscription_data: { tier_name: "Gold" } }, expected: "Speaker joined Gold as a subscriber of Preview Guild!", systemIcon: true },
  { name: "renewal without duration", patch: { type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, role_subscription_data: { tier_name: "Gold", is_renewal: true } }, expected: "Speaker renewed Gold in their Preview Guild membership!", systemIcon: true },
  { name: "one month", patch: { type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, role_subscription_data: { tier_name: "Gold", total_months_subscribed: 1 } }, expected: "Speaker joined Gold and has been a subscriber of Preview Guild for 1 month!", systemIcon: true },
  { name: "multiple months", patch: { type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, role_subscription_data: { tier_name: "Gold", total_months_subscribed: 2, is_renewal: true } }, expected: "Speaker renewed Gold and has been a subscriber of Preview Guild for 2 months!", systemIcon: true },
  { name: "app premium", patch: { type: MessageType.GUILD_APPLICATION_PREMIUM_SUBSCRIPTION, application: { name: "Pingu" } }, expected: "Speaker upgraded Pingu to premium for this server! 🎉", systemIcon: true },
  { name: "deleted app premium", patch: { type: MessageType.GUILD_APPLICATION_PREMIUM_SUBSCRIPTION }, expected: "Speaker upgraded a deleted application to premium for this server! 🎉", systemIcon: true },
  { name: "integration added", patch: { type: MessageType.PRIVATE_CHANNEL_INTEGRATION_ADDED, application: { name: "Pingu" } }, expected: "Speaker added the Pingu app. See our help center for more info.", systemIcon: false },
  { name: "deleted integration added", patch: { type: MessageType.PRIVATE_CHANNEL_INTEGRATION_ADDED }, expected: "Speaker added a deleted application. See our help center for more info.", systemIcon: false },
  { name: "integration removed", patch: { type: MessageType.PRIVATE_CHANNEL_INTEGRATION_REMOVED, application: { name: "Pingu" } }, expected: "Speaker removed the Pingu app. See our help center for more info.", systemIcon: false },
  { name: "deleted integration removed", patch: { type: MessageType.PRIVATE_CHANNEL_INTEGRATION_REMOVED }, expected: "Speaker removed a deleted application. See our help center for more info.", systemIcon: false },
])("specialized reply captions replace wire content: $name", ({ patch, expected, systemIcon }) => {
  const source = message({ content: "RAW_SYSTEM_CONTENT", ...patch });
  const html = replyPreview(source);
  expect(text(html)).toContain(expected);
  expect(html).not.toContain("RAW_SYSTEM_CONTENT");
  expect(html.includes('class="replySystemIcon"')).toBe(systemIcon);
  if (systemIcon) {
    expect(text(html).split("Speaker")).toHaveLength(2);
    expect(html).not.toContain('class="replyAvatar"');
    expect(replyPreview(source, true)).not.toContain('class="replySystemIcon"');
  }
  expect(text(threadPreview(source))).toContain("RAW_SYSTEM_CONTENT");
});

test("bot inviter names follow actors hydrated from subsequent messages", () => {
  const actor = { ...viewer, id: "3", global_name: "Original inviter" };
  const source = message({ type: MessageType.USER_JOIN, author: { ...speaker, bot: true }, actor });
  emit("MESSAGE_CREATE", source);
  emit("MESSAGE_CREATE", message({ actor: { ...actor, global_name: "Updated inviter" } }));
  expect(text(replyPreview(source))).toContain("Updated inviter has added Speaker to the server.");
});

test.each<{ music: NonNullable<NonNullable<Message["guild_space_data"]>["music"]>; expected: string }>([
  { music: { event: 1, track_title: "New track" }, expected: "New track is the new top song!" },
  { music: { event: 1, track_title: "" }, expected: "There’s a new top song in Popular Music." },
  { music: { event: 2, artist_name: "New artist" }, expected: "New artist is the new top artist!" },
  { music: { event: 2 }, expected: "There’s a new top artist in Popular Music." },
  { music: { event: 3, user_id: viewer.id }, expected: "Viewer is the new top listener!" },
  { music: { event: 3, user_id: "missing" }, expected: "There’s a new top listener in Popular Music." },
])("shared-space music replies describe their event: $expected", ({ music, expected }) => {
  const source = message({ type: MessageType.GUILD_SPACE_MESSAGE, content: "RAW_HUB_CONTENT", guild_space_data: { music } });
  expect(text(replyPreview(source))).toContain(expected);
  expect(replyPreview(source)).not.toContain("RAW_HUB_CONTENT");
});

test.each([
  { event: 1, stat: 1, value: 3600000, expected: "Speaker won this week’s competition with 1h 0m of game time." },
  { event: 1, stat: 2, value: 1, secondary_value: 60000, expected: "Speaker won this week’s competition with 1 game day and 1m of game time." },
  { event: 1, stat: 3, value: 2, secondary_value: 0, expected: "Speaker won this week’s competition with 2 unique games and 0m of game time." },
  { event: 2, stat: 1, value: 0, expected: "A new leaderboard begins! Who will be this week’s winner with the most game time? So far Speaker is in the lead." },
  { event: 2, stat: 2, value: 0, expected: "A new leaderboard begins! Who will be this week’s winner with the most game days? So far Speaker is in the lead." },
  { event: 2, stat: 3, value: 0, expected: "A new leaderboard begins! Who will be this week’s winner with the most unique games played? So far Speaker is in the lead." },
  { event: 3, stat: 1, value: 3660000, expected: "Speaker took 1st Place from Viewer on the leaderboard with 1h 1m of game time." },
  { event: 3, stat: 2, value: 2, secondary_value: 120000, expected: "Speaker took 1st Place from Viewer on the leaderboard with 2 game days and 2m of game time." },
  { event: 3, stat: 3, value: -1, secondary_value: -1, expected: "Speaker took 1st Place from Viewer on the leaderboard with -1 unique game and 0m of game time." },
])("shared-space leaderboard replies cover event $event stat $stat", ({ expected, ...board }) => {
  const source = message({ type: MessageType.GUILD_SPACE_MESSAGE, guild_space_data: { leaderboard: { user_id: speaker.id, secondary_user_id: viewer.id, ...board } } });
  expect(text(replyPreview(source))).toContain(expected);
});

test("hub events retain raw text or attachment fallback when metadata is unsupported", () => {
  const unsupported = message({ type: MessageType.GUILD_SPACE_MESSAGE, content: "**Original hub update**", guild_space_data: { music: { event: 4 } } });
  expect(text(replyPreview(unsupported))).toContain("**Original hub update**");
  const empty = message({ type: MessageType.GUILD_SPACE_MESSAGE, guild_space_data: { leaderboard: { event: 1, stat: 4, user_id: speaker.id, value: 1 } } });
  expect(text(replyPreview(empty))).toContain("Click to see attachment");
  expect(replyPreview(empty)).toContain('class="repliedTextContentTrailingIcon"');
  const board = message({ type: MessageType.GUILD_SPACE_MESSAGE, guild_space_data: {
    music: { event: 4 }, leaderboard: { event: 1, stat: 1, user_id: speaker.id, value: 59999 } } });
  expect(text(replyPreview(board))).toContain("Speaker won this week’s competition with 0m of game time.");
});

test("known music events take precedence over a simultaneous leaderboard event", () => {
  const source = message({ type: MessageType.GUILD_SPACE_MESSAGE, guild_space_data: { music: { event: 1, track_title: "Music first" },
    leaderboard: { event: 1, stat: 1, user_id: speaker.id, value: 3600000 } } });
  const html = replyPreview(source);
  expect(text(html)).toContain("Music first is the new top song!");
  expect(text(html)).not.toContain("won this week");
});

test("hub subject nicknames use current guild membership and missing subjects retain the captured unknown-user label", () => {
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: speaker, nick: "Guild leader", roles: [] });
  const source = message({ type: MessageType.GUILD_SPACE_MESSAGE, guild_space_data: { leaderboard: { event: 3, stat: 1, user_id: speaker.id, secondary_user_id: "missing", value: 3600000 } } });
  expect(text(replyPreview(source))).toContain("Guild leader took 1st Place from unknown-user on the leaderboard");
});

test.each(["blocked", "ignored"])("%s leaderboard participants do not disclose the derived caption", (reason) => {
  emit("RELATIONSHIP_ADD", { id: viewer.id, type: reason === "blocked" ? 2 : 1, user_ignored: reason === "ignored" });
  const source = message({ type: MessageType.GUILD_SPACE_MESSAGE, content: "PRIVATE_HUB_CONTENT",
    guild_space_data: { leaderboard: { event: 3, stat: 1, user_id: speaker.id, secondary_user_id: viewer.id, value: 3600000 } } });
  const html = replyPreview(source);
  expect(text(html)).toContain(reason === "blocked" ? "Blocked message" : "Ignored message");
  expect(html).not.toContain("PRIVATE_HUB_CONTENT");
  expect(text(html)).not.toContain("took 1st Place");
});

test("history denial hides cached thread snippets without hiding live same-channel replies", () => {
  const source = message({ content: "LIVE_REPLY_TEXT" });
  threadPreview(source);
  emit("CHANNEL_UPDATE", { id: "110", permission_overwrites: [{ id: viewer.id, type: 1, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  expect(threadPreview(source)).not.toContain("LIVE_REPLY_TEXT");
  expect(text(replyPreview(source))).toContain("LIVE_REPLY_TEXT");
});

test.each([MessageType.REPLY, MessageType.CONTEXT_MENU_COMMAND])("missing targets stay loadable instead of showing an attachment placeholder, type=%s", (type) => {
  const parent = message({ type, message_reference: { channel_id: threadId, message_id: "999" } });
  const html = renderToStaticMarkup(<ReplyLine message={parent} channel={channel()} compact={false} />);
  expect(text(html)).toContain("Message could not be loaded");
  expect(html).toContain('role="button"');
  expect(text(html)).not.toContain("Click to see attachment");
});

test("an explicitly deleted reference never reuses cached content or keeps jump controls", () => {
  const source = message({ content: "DELETED_CACHED_SECRET", interaction: command });
  threadPreview(source);
  const deleted = replyPreview(null, false, source.id);
  expect(deleted).not.toContain("DELETED_CACHED_SECRET");
  expect(deleted).not.toContain("Jump To Reply");
  expect(deleted).not.toContain('role="button"');
  expect(deleted).toContain("Original message was deleted");
});
