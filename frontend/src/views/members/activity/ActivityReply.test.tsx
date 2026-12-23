import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import { ChannelType, RelationshipType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import type { SendMessageInput } from "@/platform/types";
import { emit, getChannel, getDraft, getMessages, setDraft } from "@/stores";
import { replyToActivity } from "@/stores/actions/activityReply";
import { sendMessage } from "@/stores/actions/messages";
import { getSelectedChannelId, select } from "@/stores/selected";
import { Permissions } from "@/utils/permissions";
import { MessageFlags } from "@/views/chat/constants";
import { ActivityReply } from "./ActivityReply";

const { request, send } = vi.hoisted(() => ({ request: vi.fn(), send: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: { request, sendMessage: send }, AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const me = { id: "10", username: "local" };
const author = { id: "20", username: "friend", avatar: null, global_name: null, discriminator: "0" };
const channel = { id: "31", type: ChannelType.GUILD_TEXT, guild_id: "30", name: "chat" };
const dm = { id: "40", type: ChannelType.DM, recipient_ids: [author.id] };
const entry: MemberActivityEntry = { id: "50", author_type: 1, author_id: author.id, content_type: 1,
  participants: [], traits: [], extra: { application_id: "60", game_name: "Co-op" } };
const target = { entry, author, channel, current: () => true };
const rights = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.READ_MESSAGE_HISTORY;

function ready(dms: Channel[] = [dm], room: Channel = channel, permissions = rights) {
  emit("READY", { user: me, users: [author], auth_session_id_hash: "account", session_id: "session", private_channels: dms,
    guilds: [{ id: channel.guild_id, roles: [{ id: channel.guild_id, permissions: String(permissions) }],
      channels: [room], members: [{ user: me, roles: [] }, { user: author, roles: [] }],
      emojis: [{ id: "61", name: "party" }, { id: "62", name: "dance", roles: ["91"] }] }] });
  select(channel.guild_id, channel.id);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: channel.id, messages: [], kind: "initial", limit: 50 });
}

function sent(id: string, input: SendMessageInput) {
  return { status: 200, body: { id: "70", channel_id: id, author: me, content: input.content, timestamp: new Date().toISOString(),
    type: 0, nonce: input.nonce, mentions: [], mention_roles: [], embeds: [], attachments: [] } };
}

beforeEach(() => {
  send.mockImplementation(async (id: string, input: SendMessageInput) => sent(id, input));
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only an explicit reply attaches a card, with a separate nonce and no effect on existing drafts", async () => {
  ready();
  setDraft(dm.id, "private draft");
  setDraft(channel.id, "guild draft");
  const pending = replyToActivity(target, false, " @silent hi :smile: ", "71");
  expect(getMessages(dm.id)).toEqual([]);
  await expect(pending).resolves.toEqual({ channelId: dm.id });
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, {
    content: "hi \u{1f604}", nonce: "71", flags: MessageFlags.SUPPRESS_NOTIFICATIONS, tts: false,
    account_id: me.id, session_id: "session", source_channel_id: channel.id, location: "content_inventory_memberlist",
    content_inventory_entry: { unverified_content: entry },
  });
  expect(request).not.toHaveBeenCalled();
  expect(getSelectedChannelId()).toBe(channel.id);
  expect(getDraft(channel.id)).toBe("guild draft");
  expect(getDraft(dm.id)).toBe("private draft");
  await sendMessage(channel.id, "normal");
  expect(send.mock.calls[1][1]).not.toHaveProperty("content_inventory_entry");
});

test("a DM is resolved for the author and not selected before dispatch", async () => {
  ready([]);
  request.mockResolvedValue({ status: 200, body: dm });
  await expect(replyToActivity(target, false, "\u{1f604}", "71")).resolves.toEqual({ channelId: dm.id });
  expect(request).toHaveBeenCalledExactlyOnceWith("POST", "/users/@me/channels", null, { recipients: [author.id] });
  expect(getSelectedChannelId()).toBe(channel.id);
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: "\u{1f604}" }));
});

test.each(["close", "session", "delete", "switch", "blocked", "request"])("DM resolution cannot outlive %s", async (reason) => {
  ready([]);
  let open = true;
  request.mockResolvedValue({ status: 200, body: dm });
  const pending = replyToActivity({ ...target, current: () => open }, false, "private", "71");
  switch (reason) {
    case "close": open = false; break;
    case "session": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" }); break;
    case "delete": emit("CHANNEL_DELETE", { id: dm.id }); break;
    case "switch": select(null, "999"); break;
    case "blocked": emit("RELATIONSHIP_ADD", { id: author.id, type: RelationshipType.BLOCKED }); break;
    case "request": emit("CHANNEL_CREATE", { ...dm, is_message_request: true }); break;
  }
  await expect(pending).resolves.toHaveProperty("error");
  expect(send).not.toHaveBeenCalled();
  if (reason === "request") expect(getChannel(dm.id)?.is_message_request).toBe(true);
  else expect(getChannel(dm.id)).toBeUndefined();
});

test.each([{ type: ChannelType.GROUP_DM }, { recipient_ids: ["21"] }, { recipient_ids: [author.id, "21"] },
  { recipients: [{ ...author, id: "21" }] }, { is_message_request: true }, { is_spam: true }, { safety_warnings: [{ type: 1 }] },
  { guild_id: channel.guild_id }, { id: channel.id }])("rejects unsafe DM creation responses %# without updating local channels", async (change) => {
  ready([]);
  request.mockResolvedValue({ status: 200, body: { ...dm, ...change } });
  await expect(replyToActivity(target, false, "private", "71")).resolves.toHaveProperty("error");
  expect(getChannel(dm.id)).toBeUndefined();
  expect(getChannel(channel.id)?.type).toBe(ChannelType.GUILD_TEXT);
  expect(send).not.toHaveBeenCalled();
});

test("empty, multiline, command, over-limit, expired and unauthorized emoji replies never open a DM", async () => {
  ready([]);
  for (const text of [" ", "@silent", "hello\nworld", "@silent /msg test private", "a".repeat(201), "<:party:61>"]) {
    await expect(replyToActivity(target, false, text, "71")).resolves.toHaveProperty("error");
  }
  await replyToActivity({ ...target, entry: { ...entry, expires_at: "2000-01-01T00:00:00Z" } }, false, "hi", "71");
  await replyToActivity({ ...target, entry: { ...entry, author_id: "21" } }, false, "hi", "71");
  expect(request).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("channel replies recheck the selected channel and both members' permissions without falling back to DMs", async () => {
  ready([], channel, Permissions.VIEW_CHANNEL);
  await replyToActivity(target, true, "hello", "71");
  ready([], { ...channel, type: ChannelType.GUILD_VOICE });
  await replyToActivity({ ...target, channel: { ...channel, type: ChannelType.GUILD_VOICE } }, true, "hello", "71");
  ready([], { ...channel, permission_overwrites: [{ id: author.id, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] });
  await expect(replyToActivity(target, true, "hello", "71")).resolves.toEqual({ error: t("BC5vfD") });
  expect(request).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("local emoji obey role restrictions, pending sends serialize, and a delivered post starts slowmode", async () => {
  ready([], { ...channel, rate_limit_per_user: 60 });
  await expect(replyToActivity(target, true, ":dance:", "71")).resolves.toEqual({ error: t("a0FPOb") });
  const first = replyToActivity(target, true, ":party:", "72");
  await expect(replyToActivity(target, true, "duplicate", "73")).resolves.toHaveProperty("error");
  await expect(first).resolves.toEqual({ channelId: channel.id });
  await expect(replyToActivity(target, true, "too soon", "74")).resolves.toHaveProperty("error");
  expect(send).toHaveBeenCalledExactlyOnceWith(channel.id, expect.objectContaining({ content: "<:party:61>" }));
});

test("a failure stays local to the card and late responses cannot enter a replacement session", async () => {
  ready();
  send.mockResolvedValueOnce({ status: 429, body: { message: "private response" } });
  await expect(replyToActivity(target, true, "hello", "71")).resolves.toEqual({ error: t("Whhv4w") });
  expect(getMessages(channel.id)).toEqual([]);
  const retry = replyToActivity(target, true, "hello", "71");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  await expect(retry).resolves.toHaveProperty("error");
  expect(getMessages(channel.id)).toEqual([]);
});

test("the default input targets the author, the header picker inserts, and two game actions replace Message", () => {
  ready();
  const render = (hasHeader: boolean, count: number) => renderToStaticMarkup(<ActivityReply {...target} close={vi.fn()} hasHeader={hasHeader}
    actions={Array.from({ length: count }, (_, i) => <button key={i}>{`action${i}`}</button>)} />);
  const rail = render(false, 0);
  expect(rail).toContain(t("4c+CAx", { channel: "@friend" }));
  expect(rail).toContain(t("lfIHs4"));
  expect(rail).toContain(t("XLGiTG"));
  const inline = render(true, 0);
  expect(inline).toContain(t("lPHwuQ"));
  expect(inline).not.toContain(t("lfIHs4"));
  const one = render(false, 1);
  expect(one).toContain(`>${t("OAJQlP")}<`);
  expect(one).toContain("action0");
  const two = render(false, 2);
  expect(two).not.toContain(`>${t("OAJQlP")}<`);
  expect(two).toContain("action1");
  expect(send).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});
