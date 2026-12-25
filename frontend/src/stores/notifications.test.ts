import { assert, beforeEach, describe, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import type { BootInfo } from "@/platform/types";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn(async () => ({ status: 200, body: {} })) },
  AppService: {
    setLocation: vi.fn(async () => undefined),
    notify: vi.fn(async () => undefined),
    setReleaseAlerts: vi.fn(async () => undefined),
    setBadge: vi.fn(async () => undefined),
    allowNotifications: vi.fn(async () => true),
    notifiedChannels: vi.fn(async (): Promise<Record<string, string>> => ({})),
    clearNotifications: vi.fn(async () => undefined),
  },
  proxied: (u: string) => u,
}));

const { dispatch, emit } = await import("./dispatcher");
await import("./index");
const n = await import("./notifications");
const { select } = await import("./selected");
const { setWindowFocused, ackChannel, getGuildUnreadState, getChannelUnreadState, getPrivateMentionCount, hasUnread, setAlwaysMarkRead, setAtBottom } = await import("./readState");
const { AppService } = await import("@/platform/native");
const { getChannel } = await import("./channel");
function storeChannel(id: string) {
  const channel = getChannel(id);
  assert.isDefined(channel);
  return channel;
}

const user = (id: string, extra: Record<string, unknown> = {}) => ({ id, username: id, discriminator: "0", global_name: null, avatar: "face", ...extra });
const VIEW = String((1n << 10n) | (1n << 11n));

interface Setup {
  guildMuted?: boolean;
  level?: number;
  suppressEveryone?: boolean;
  status?: string;
  threadFlags?: number | null;
}

function ready(o: Setup = {}) {
  emit("READY", {
    user: user("me", { mfa_enabled: true }),
    session_id: "desktop",
    users: [user("other"), user("blocked"), user("123", { global_name: "Friend" })],
    guilds: [
      {
        id: "g",
        data_mode: "full",
        joined_at: "2026-01-01T00:00:00Z",
        properties: { id: "g", name: "Guild", icon: null, owner_id: "other", features: [], default_message_notifications: 0 },
        roles: [
          { id: "g", name: "@everyone", color: 0, hoist: false, position: 0, permissions: VIEW, managed: false, mentionable: false },
          { id: "r1", name: "Mods", color: 0, hoist: false, position: 1, permissions: "0", managed: false, mentionable: true },
        ],
        channels: [
          { id: "cat", type: 4, guild_id: "g", name: "Text Channels" },
          { id: "general", type: 0, guild_id: "g", name: "general", parent_id: "cat" },
          { id: "loose", type: 0, guild_id: "g", name: "loose" },
        ],
        threads: [
          {
            id: "thread",
            type: 11,
            guild_id: "g",
            name: "help",
            parent_id: "general",
            thread_metadata: { archived: false, auto_archive_duration: 1440, archive_timestamp: "2026-01-01T00:00:00Z", locked: false },
            ...(o.threadFlags === null ? {} : { member: { join_timestamp: "2026-01-01T00:00:00Z", flags: o.threadFlags ?? 0 } }),
          },
        ],
        emojis: [],
        stickers: [],
      },
    ],
    merged_members: [[{ user_id: "me", roles: ["r1"], joined_at: "2026-01-01T00:00:00Z" }]],
    private_channels: [{ id: "dm", type: 1, recipient_ids: ["other"] }],
    relationships: [
      { id: "blocked", type: 2, user_id: "blocked", nickname: null },
      { id: "friend-req", type: 3, user_id: "other", nickname: null },
    ],
    read_state: { entries: [], partial: false },
    user_guild_settings: {
      entries: [
        {
          guild_id: "g",
          muted: o.guildMuted ?? false,
          mute_config: null,
          message_notifications: o.level ?? 0,
          suppress_everyone: o.suppressEveryone ?? false,
          suppress_roles: false,
          channel_overrides: [],
        },
      ],
      partial: false,
    },
    user_settings: { status: { status: { value: o.status ?? "online" } } },
  });
  select(null, null);
  setWindowFocused(true);
}

let seq = 1000;
function msg(channelId: string, extra: Partial<Message> = {}): Message {
  seq++;
  return {
    id: ((BigInt(Date.UTC(2026, 5, 1) + seq * 1000) - 1420070400000n) << 22n).toString(),
    channel_id: channelId,
    guild_id: channelId === "dm" ? undefined : "g",
    author: user("other"),
    content: "hello",
    timestamp: "",
    edited_timestamp: null,
    tts: false,
    mention_everyone: false,
    mentions: [],
    mention_roles: [],
    attachments: [],
    embeds: [],
    pinned: false,
    type: 0,
    ...extra,
  };
}

const mentionMe = { mentions: [user("me")] };

describe("shouldNotify decision table", () => {
  beforeEach(() => ready());

  test("all messages guild notifies for plain messages, not own or blocked authors", () => {
    expect(n.shouldNotify(msg("general"), false)).toBe(true);
    expect(n.shouldNotify(msg("general", { author: user("me") }), false)).toBe(false);
    expect(n.shouldNotify(msg("general", { author: user("blocked") }), false)).toBe(false);
  });

  test("@silent messages never notify", () => {
    expect(n.shouldNotify(msg("general", { flags: 4096, ...mentionMe }), false)).toBe(false);
  });

  test("muted guild suppresses even mentions", () => {
    ready({ guildMuted: true });
    expect(n.shouldNotify(msg("general", mentionMe), false)).toBe(false);
  });

  test("only mentions: plain no, user and role mentions yes, @everyone unless suppressed", () => {
    ready({ level: 1 });
    expect(n.shouldNotify(msg("general"), false)).toBe(false);
    expect(n.shouldNotify(msg("general", mentionMe), false)).toBe(true);
    expect(n.shouldNotify(msg("general", { mention_roles: ["r1"] }), false)).toBe(true);
    expect(n.shouldNotify(msg("general", { mention_everyone: true }), false)).toBe(true);
    ready({ level: 1, suppressEveryone: true });
    expect(n.shouldNotify(msg("general", { mention_everyone: true }), false)).toBe(false);
  });

  test("nothing setting never notifies", () => {
    ready({ level: 2 });
    expect(n.shouldNotify(msg("general", mentionMe), false)).toBe(false);
  });

  test("do not disturb suppresses everything", () => {
    ready({ status: "dnd" });
    expect(n.shouldNotify(msg("dm"), false)).toBe(false);
  });

  test("focus mode expires independently of manual status and cannot outlive a session", async () => {
    const { mergeSettingsLocal } = await import("./userSettings");
    vi.useFakeTimers();
    try {
      select(null, "dm");
      const until = String(Date.now() + 60_000);
      mergeSettingsLocal({ notifications: { quietMode: true, focusModeExpiresAtMs: until } });
      expect(n.shouldNotifyInSelectedChannel(msg("dm"))).toBe(false);
      expect(n.shouldAlertCall(storeChannel("dm"), user("other"))).toBe(false);
      vi.advanceTimersByTime(60_000);
      expect(n.shouldNotifyInSelectedChannel(msg("dm"))).toBe(true);
      expect(n.shouldAlertCall(storeChannel("dm"), user("other"))).toBe(true);
      mergeSettingsLocal({ notifications: { quietMode: true, focusModeExpiresAtMs: String(Date.now() + 1000) } });
      ready({ status: "dnd" });
      vi.advanceTimersByTime(1000);
      expect(n.shouldNotify(msg("dm"), false)).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  test("own downtime suppresses message, selected-channel and incoming-call alerts until its exclusive end", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 5, 9));
      const restricted_schedule = { rules: [{ rule_id: "self", label: "Morning", days: [1], enabled: true,
        start_time: { hours: 9, minutes: 0 }, end_time: { hours: 10, minutes: 0 } }] };
      emit("USER_UPDATE", { id: "me", restricted_schedule });
      select(null, "dm");
      expect(n.shouldNotify(msg("dm"), true)).toBe(false);
      expect(n.shouldNotifyInSelectedChannel(msg("dm"))).toBe(false);
      expect(n.shouldAlertCall(storeChannel("dm"), user("other"))).toBe(false);
      emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: "another-teen", restrictedSchedule: null });
      expect(n.shouldNotify(msg("dm"), true)).toBe(false);
      vi.setSystemTime(new Date(2026, 0, 5, 10));
      expect(n.shouldNotify(msg("dm"), true)).toBe(true);
      expect(n.shouldNotifyInSelectedChannel(msg("dm"))).toBe(true);
      expect(n.shouldAlertCall(storeChannel("dm"), user("other"))).toBe(true);
      vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
      ready();
      expect(n.shouldNotify(msg("dm"), true)).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  test("the selected channel only notifies while the window is unfocused", () => {
    select("g", "general");
    expect(n.shouldNotify(msg("general"), false)).toBe(false);
    expect(n.shouldNotify(msg("general"), true)).toBe(true);
  });

  test("personal bot replies never play channel alerts or show a preview", () => {
    const reply = msg("dm", { flags: 64, ...mentionMe });
    expect(n.shouldNotify(reply, true)).toBe(false);
    select(null, "dm");
    expect(n.shouldNotifyInSelectedChannel(reply)).toBe(false);
  });

  test("call history never produces a second sound or a message banner", () => {
    select(null, "dm");
    const call = msg("dm", { type: 3, call: { participants: ["other"], ended_timestamp: null } });
    expect(n.shouldNotify(call, true)).toBe(false);
    expect(n.shouldNotifyInSelectedChannel(call)).toBe(false);
  });

  test.each([2, 13])("plain voice chat alerts require this session in the same room (type %i)", (type) => {
    emit("CHANNEL_UPDATE", { id: "loose", type });
    const self = { guild_id: "g", user_id: "me", channel_id: "loose", session_id: "desktop" };
    emit("VOICE_STATE_UPDATE", { ...self, session_id: "phone" });
    expect(n.shouldNotify(msg("loose"), false)).toBe(false);
    expect(n.shouldNotify(msg("loose", mentionMe), false)).toBe(true);
    emit("VOICE_STATE_UPDATE", self);
    expect(n.shouldNotify(msg("loose"), false)).toBe(true);
    emit("CONNECTION_CLOSED", null);
    expect(n.shouldNotify(msg("loose"), false)).toBe(false);
    emit("RESUMED", {});
    expect(n.shouldNotify(msg("loose"), false)).toBe(true);
    emit("VOICE_STATE_UPDATE", { ...self, channel_id: null });
    expect(n.shouldNotify(msg("loose"), false)).toBe(false);
  });

  test("DMs notify by default", () => {
    expect(n.shouldNotify(msg("dm"), false)).toBe(true);
  });

  test.each([{ is_message_request: true }, { is_spam: true }, { flags: 34 }, { flags: 1 << 26 }])("filtered DMs suppress previews and sounds: %o", (patch) => {
    select(null, "dm");
    emit("CHANNEL_UPDATE", { id: "dm", ...patch });
    expect(n.shouldNotify(msg("dm", mentionMe), true)).toBe(false);
    expect(n.shouldNotifyInSelectedChannel(msg("dm"))).toBe(false);
  });

  test("thread mutes suppress notifications and selected-channel sounds only for our membership", () => {
    const member = { id: "thread", flags: 3, join_timestamp: "2026-01-01T00:00:00Z", muted: true };
    select("g", "thread");
    emit("THREAD_MEMBER_UPDATE", { ...member, user_id: "other" });
    expect(n.shouldNotify(msg("thread"), true)).toBe(true);
    emit("THREAD_MEMBER_UPDATE", { ...member, user_id: "me" });
    expect(n.shouldNotify(msg("thread", mentionMe), true)).toBe(false);
    expect(n.shouldNotifyInSelectedChannel(msg("thread"))).toBe(false);
    emit("THREAD_MEMBER_UPDATE", { ...member, mute_config: { end_time: "2001-01-01T00:00:00Z" } });
    expect(n.shouldNotify(msg("thread"), true)).toBe(true);
    expect(n.shouldNotifyInSelectedChannel(msg("thread"))).toBe(true);
  });

  test("a thread inherits a category opt-in and its mute through the parent", () => {
    ready({ threadFlags: 2 });
    const category = (muted: boolean) => emit("USER_GUILD_SETTINGS_UPDATE", {
      guild_id: "g", flags: 16384, message_notifications: 0, channel_overrides: [{ channel_id: "cat", flags: 4096, muted }],
    });
    category(false);
    expect(n.shouldNotify(msg("thread"), false)).toBe(true);
    category(true);
    expect(n.shouldNotify(msg("thread", mentionMe), false)).toBe(false);
  });

  test("threads follow the thread member flags, then the parent", () => {
    ready({ threadFlags: null });
    expect(n.shouldNotify(msg("thread"), false)).toBe(false);
    ready({ threadFlags: 2 });
    expect(n.shouldNotify(msg("thread"), false)).toBe(true);
    ready({ threadFlags: 8 });
    expect(n.shouldNotify(msg("thread", mentionMe), false)).toBe(false);
    ready({ threadFlags: 0, level: 1 });
    expect(n.shouldNotify(msg("thread"), false)).toBe(false);
    expect(n.shouldNotify(msg("thread", mentionMe), false)).toBe(true);
  });
});

test("release alerts require the official DM and this session's compatible manifest entry", async () => {
  const { useChangelog } = await import("./changelog");
  ready();
  const author = user("1232523165893132288", { username: "Discord", system: true, bot: true });
  emit("CHANNEL_CREATE", { id: "dm", type: 1, recipients: [author], recipient_ids: [author.id] });
  const latest = msg("dm", { type: 47, author, changelog_id: "89" });
  setWindowFocused(false);
  vi.mocked(AppService.notify).mockClear();
  n.handleMessageCreate(latest);
  useChangelog.setState({ latestId: "89" });
  n.handleMessageCreate({ ...latest, changelog_id: undefined });
  n.handleMessageCreate({ ...latest, changelog_id: "88" });
  n.handleMessageCreate({ ...latest, author: user("other") });
  n.handleMessageCreate({ ...latest, channel_id: "general", guild_id: "g" });
  expect(AppService.notify).not.toHaveBeenCalled();
  n.handleMessageCreate(latest);
  expect(AppService.notify).toHaveBeenCalledOnce();
  ready();
  expect(useChangelog.getState().latestId).toBeNull();
});

test("restricted channels and media posts behind a revoked parent never show desktop previews", () => {
  ready();
  vi.mocked(AppService.notify).mockClear();
  setWindowFocused(false);
  emit("THREAD_CREATE", { ...storeChannel("thread"), id: "media", type: 19 });
  emit("CHANNEL_UPDATE", { id: "general", nsfw: true });
  n.handleMessageCreate(msg("general"));
  n.handleMessageCreate(msg("media"));
  emit("CHANNEL_UPDATE", { id: "general", nsfw: false, permission_overwrites: [{ id: "me", type: 1, deny: "1024", allow: "0" }] });
  n.handleMessageCreate(msg("media"));
  expect(AppService.notify).not.toHaveBeenCalled();
  emit("CHANNEL_UPDATE", { id: "general", permission_overwrites: [] });
  n.handleMessageCreate(msg("media"));
  expect(AppService.notify).toHaveBeenCalledOnce();
});

test("a removed role cannot grant a desktop preview or leave a new badge", () => {
  ready();
  setWindowFocused(false);
  vi.mocked(AppService.notify).mockClear();
  emit("GUILD_ROLE_DELETE", { guild_id: "g", role_id: "g" });
  const hidden = msg("general", mentionMe);
  n.handleMessageCreate(hidden);
  emit("MESSAGE_CREATE", hidden);
  expect(AppService.notify).not.toHaveBeenCalled();
  emit("GUILD_ROLE_CREATE", { guild_id: "g", role: { id: "g", permissions: VIEW } });
  expect(getGuildUnreadState("g").mentionCount).toBe(0);
});

describe("notification content", () => {
  beforeEach(() => ready());
  const iso = (s: string) => `\u2068${s}\u2069`;

  test.each([
    ["dm", 1, "you"],
    ["group", 3, "the group"],
    ["general", 0, "the channel"],
    ["thread", 11, "the channel"],
  ] as const)("activity notification in %s names the intended audience but no player identifiers", (id, type, audience) => {
    const channel = id === "group" ? { id, type, name: "Group", recipient_ids: ["other", "123"] } : storeChannel(id);
    const body = (fields: Partial<Message>) => n.notificationContent(channel, msg(id, { content: "", ...fields }), user("other")).body;
    const listen = { activity: { type: 3, party_id: "spotify:private", session_id: "private" } };
    expect(body(listen)).toBe(`other invited ${audience} to listen on Spotify`);
    const game = { application: { id: "42", name: "Orbit" }, activity: { type: 1, party_id: "party", name_override: "untrusted" } };
    expect(body(game)).toBe(`other invited ${audience} to play Orbit`);
    expect(body({ ...game, activity: { type: 5 } })).toBe("other has requested an invite to Orbit");
    expect(body({ ...listen, application: game.application, content: "unchanged" })).toBe("unchanged");
    expect(body({ ...listen, message_reference: { type: 1, channel_id: "dm", message_id: "21" } })).not.toContain("Spotify");
  });

  test("guild channel titles name the channel and its category", () => {
    const { title, body } = n.notificationContent(storeChannel("general"), msg("general", { content: "hi <@123> <:wave:42>" }), user("other"));
    expect(title).toBe(`${iso("other")} (${iso("#general")}, ${iso("Text Channels")})`);
    expect(body).toBe("hi @Friend :wave:");
    expect(n.notificationContent(storeChannel("loose"), msg("loose"), user("other")).title).toBe(`${iso("other")} (${iso("#loose")})`);
  });

  test("DM titles are the author name, empty messages describe attachments", () => {
    const m = msg("dm", { content: "", attachments: [{ id: "a", filename: "cat.png", size: 1, url: "", proxy_url: "" }] });
    expect(n.notificationContent(storeChannel("dm"), m, user("other"))).toEqual({ title: "other", body: "Uploaded cat.png" });
  });

  test("legacy stickers fill empty notification bodies without overriding current stickers or forward privacy", () => {
    const stickers = [{ id: "10", name: "Wave", format_type: 1 }];
    const m = msg("dm", { content: "", stickers, sticker_items: [] });
    const body = () => n.notificationContent(storeChannel("dm"), m, user("other")).body;
    expect(body()).toBe("Sent a sticker: Wave");
    m.sticker_items = [{ id: "11", name: "Hi", format_type: 2 }];
    expect(body()).toBe("Sent a sticker: Hi");
    m.message_reference = { type: 1, channel_id: "other", message_id: "10" };
    expect(body()).toBe("Forwarded a message");
  });

  test("notifications never use suppressed cards, system payloads or unrendered link fields as message text", () => {
    const fields = [{ name: "Status", value: "Online" }];
    const body = (embeds: Message["embeds"], flags = 0) => n.notificationContent(storeChannel("dm"), msg("dm", { content: "", embeds, flags }), user("other")).body;
    expect(body([{ type: "rich", fields }])).toBe("Status Online");
    for (const flags of [4, 32768]) expect(body([{ title: "private" }], flags)).toBe("");
    for (const type of ["link", "article", "components", "age_verification_system_notification", "post_preview"]) {
      expect(body([{ type, fields }])).toBe("");
    }
    expect(body([{ type: "gift", title: "private" }, { title: "private", flags: 64 }, { title: "News", description: "Update" }])).toBe("News Update");
  });

  test("a Checkpoint notification names the card without exposing its contents", () => {
    const m = msg("dm", { content: "", components: [{ type: 20, content: "Year in review" }] });
    expect(n.notificationContent(storeChannel("dm"), m, user("other")).body).toBe("Sent their Checkpoint");
  });

  test("threads quote the thread name and name the parent", () => {
    expect(n.notificationContent(storeChannel("thread"), msg("thread"), user("other")).title).toBe(`${iso("other")} (${iso('"help"')}, ${iso("general")})`);
  });
});

describe("message handling and badge", () => {
  beforeEach(() => {
    ready();
    vi.mocked(AppService.notify).mockClear();
  });

  function postEvent(id: string, extra: Record<string, unknown> = {}) {
    dispatch({ t: "THREAD_CREATE", s: 3, d: {
      id, guild_id: "g", type: 11, name: "Quick question", parent_id: "forum", owner_id: "other", newly_created: true, ...extra,
    } });
  }

  test("only live new posts in a visible forum notify, not thread discovery or a local event replay", () => {
    const stop = n.startNotifications();
    try {
      emit("CHANNEL_CREATE", { id: "forum", guild_id: "g", type: 15, name: "help", parent_id: "cat" });
      emit("GUILD_MEMBER_UPDATE", { guild_id: "g", user: user("other"), nick: "River", roles: [] });
      postEvent("1", { newly_created: false });
      postEvent("2", { parent_id: "general" });
      postEvent("3", { owner_id: "me" });
      postEvent("4", { owner_id: "blocked" });
      postEvent("5", { owner_id: "unknown" });
      postEvent("6", { guild_id: "different" });
      expect(AppService.notify).not.toHaveBeenCalled();
      postEvent("7");
      expect(AppService.notify).toHaveBeenCalledWith({
        accountId: "me", channelId: "7", messageId: "7", kind: "forum", flash: false,
        title: "Guild (#help)", body: "Quick question - Posted by River",
      });
      emit("THREAD_CREATE", storeChannel("7"));
      emit("CHANNEL_UPDATE", { id: "forum", nsfw: true });
      postEvent("8");
      emit("CHANNEL_UPDATE", { id: "forum", nsfw: false, permission_overwrites: [{ id: "g", type: 0, allow: "0", deny: "1024" }] });
      postEvent("9");
      expect(AppService.notify).toHaveBeenCalledOnce();
    } finally {
      stop();
    }
  });

  test("a due reminder alerts once, unless it was removed first", () => {
    vi.useFakeTimers({ now: Date.parse("2026-10-01T10:00:00Z") });
    const stop = n.startNotifications();
    const save = (id: string, minutes: number) => emit("SAVED_MESSAGE_CREATE", {
      save_data: { channel_id: "dm", message_id: id, saved_at: "2026-10-01T10:00:00Z", due_at: new Date(Date.now() + minutes * 60_000).toISOString() },
      message: { id, channel_id: "dm", type: 0, content: "water the plants", author: user("other"), embeds: [], attachments: [] },
    });
    try {
      save("1", 5);
      save("2", 10);
      vi.advanceTimersByTime(5 * 60_000);
      expect(AppService.notify).toHaveBeenCalledOnce();
      expect(AppService.notify).toHaveBeenCalledWith(expect.objectContaining({ channelId: "dm", messageId: "1", title: "⏰ Reminder Due", body: "water the plants" }));
      emit("SAVED_MESSAGE_DELETE", { channel_id: "dm", message_id: "2" });
      vi.advanceTimersByTime(20 * 60_000);
      expect(AppService.notify).toHaveBeenCalledOnce();
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  test("media post alerts override the reply level but not mute, focus or Streamer Mode", async () => {
    const { useStreamerMode } = await import("@/views/settings/streamerMode");
    const previous = useStreamerMode.getState();
    const router = await import("@/router");
    const route = vi.spyOn(router, "getRoute").mockReturnValue({ name: "channel", guildId: "g", channelId: "forum", threadId: null, messageId: null });
    const stop = n.startNotifications();
    const alerts = (flags: number, level: number, muted?: string) => emit("USER_GUILD_SETTINGS_UPDATE", {
      guild_id: "g", muted: muted === "g", message_notifications: level, channel_overrides: [
        { channel_id: "forum", flags, message_notifications: 3, muted: muted === "forum" },
        { channel_id: "cat", message_notifications: 3, muted: muted === "cat" },
      ],
    });
    try {
      emit("CHANNEL_CREATE", { id: "forum", guild_id: "g", type: 16, name: "art", parent_id: "cat" });
      alerts(8192, 0);
      postEvent("1");
      alerts(0, 1);
      postEvent("2");
      for (const muted of ["cat", "forum", "g"]) {
        alerts(16384, 2, muted);
        postEvent(`mute-${muted}`);
      }
      alerts(16384, 2);
      select("g", "forum");
      postEvent("3");
      setWindowFocused(false);
      useStreamerMode.setState({ enabled: true, disableNotifications: true });
      postEvent("4");
      expect(AppService.notify).not.toHaveBeenCalled();
      useStreamerMode.setState({ disableNotifications: false, hideInstantInvites: true });
      postEvent("5", { type: 19, name: "Join https://discord.gg/example" });
      expect(AppService.notify).toHaveBeenCalledOnce();
      expect(AppService.notify).toHaveBeenCalledWith(expect.objectContaining({ channelId: "5", title: "Guild (#art)", flash: true }));
      expect(vi.mocked(AppService.notify).mock.calls[0][0].body).not.toContain("discord.gg/example");
    } finally {
      stop();
      setWindowFocused(true);
      route.mockRestore();
      useStreamerMode.setState(previous, true);
    }
    postEvent("6");
    expect(AppService.notify).toHaveBeenCalledOnce();
  });

  describe("Stage and event announcements", () => {
    const stage = { guild_id: "g", channel_id: "stage", id: "80", topic: "Office hours", host_id: "123", send_start_notification: true };
    const invite = { guild_id: "g", channel_id: "stage", user_id: "me", session_id: "desktop", suppress: false, request_to_speak_timestamp: "2026-07-12T10:00:00Z" };
    const event = { guild_id: "g", channel_id: "voice", id: "90", entity_type: 2, status: 2, name: "Book club", notification_type: 1, host_id: "123" };
    const external = { ...event, id: "91", channel_id: null, entity_type: 3, host_id: undefined };
    const live = (t: string, d: unknown) => dispatch({ t, d, s: 7 });
    const denyConnect = [{ id: "g", type: 0, allow: "0", deny: "1048576" }];
    beforeEach(() => {
      for (const [id, type] of [["stage", 13], ["voice", 2]]) {
        emit("CHANNEL_CREATE", { id, type, guild_id: "g", name: id, permission_overwrites: [{ id: "g", type: 0, allow: "1048576", deny: "0" }] });
      }
      emit("STAGE_INSTANCE_CREATE", stage);
      return n.startNotifications();
    });

    test("live Stage announcements check host, current room and mutes, then deduplicate updates", () => {
      emit("STAGE_INSTANCE_UPDATE", stage);
      live("STAGE_INSTANCE_UPDATE", { ...stage, id: "old" });
      live("STAGE_INSTANCE_UPDATE", { ...stage, send_start_notification: false });
      for (const host_id of ["me", "blocked", "absent"]) live("STAGE_INSTANCE_UPDATE", { ...stage, host_id });
      emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "g", muted: true });
      live("STAGE_INSTANCE_UPDATE", stage);
      emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "g", muted: false, message_notifications: 2 });
      live("STAGE_INSTANCE_UPDATE", stage);
      emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "g", message_notifications: 1 });
      live("VOICE_STATE_UPDATE", { ...invite, suppress: true });
      live("STAGE_INSTANCE_UPDATE", stage);
      live("VOICE_STATE_UPDATE", { ...invite, channel_id: null });
      expect(AppService.notify).not.toHaveBeenCalled();
      live("STAGE_INSTANCE_UPDATE", stage);
      live("STAGE_INSTANCE_UPDATE", { ...stage, topic: "New topic" });
      expect(AppService.notify).toHaveBeenCalledOnce();
      expect(AppService.notify).toHaveBeenCalledWith({
        accountId: "me", channelId: "stage", resourceId: "80", guildId: "g", kind: "stage", flash: false,
        title: "Guild is hosting a live Stage", body: 'Friend: @everyone "Office hours" is starting. Listen in!',
      });
      live("STAGE_INSTANCE_DELETE", stage);
      live("STAGE_INSTANCE_UPDATE", stage);
      expect(AppService.notify).toHaveBeenCalledOnce();
    });

    test("speaker invites use the final local voice state and do not replay on mute changes", () => {
      emit("VOICE_STATE_UPDATE", invite);
      live("VOICE_STATE_UPDATE", { ...invite, session_id: "phone" });
      live("VOICE_STATE_UPDATE", { ...invite, user_id: "other" });
      live("VOICE_STATE_UPDATE_BATCH", { voice_states: [invite, { ...invite, suppress: true }] });
      expect(AppService.notify).not.toHaveBeenCalled();
      live("VOICE_STATE_UPDATE_BATCH", { voice_states: [invite] });
      live("VOICE_STATE_UPDATE", { ...invite, self_mute: true });
      expect(AppService.notify).toHaveBeenCalledOnce();
      expect(AppService.notify).toHaveBeenCalledWith({
        accountId: "me", channelId: "stage", resourceId: "80", guildId: "g", kind: "stage-invite", flash: false,
        title: "stage", body: "You have been invited to speak in stage about Office hours.",
      });
      live("VOICE_STATE_UPDATE", { ...invite, request_to_speak_timestamp: null });
      live("VOICE_STATE_UPDATE", { ...invite, request_to_speak_timestamp: "2026-07-12T11:00:00Z" });
      expect(AppService.notify).toHaveBeenCalledTimes(2);
      emit("CHANNEL_UPDATE", { id: "stage", permission_overwrites: denyConnect });
      live("VOICE_STATE_UPDATE", { ...invite, request_to_speak_timestamp: "2026-07-12T12:00:00Z" });
      expect(AppService.notify).toHaveBeenCalledTimes(2);
    });

    test("scheduled starts require a live attendee signal and a visible destination, once per occurrence", () => {
      const start = (d: unknown) => live("GUILD_SCHEDULED_EVENT_UPDATE", d);
      live("GUILD_SCHEDULED_EVENT_CREATE", event);
      emit("GUILD_SCHEDULED_EVENT_UPDATE", event);
      start({ ...event, notification_type: undefined });
      start({ ...event, notification_type: 2 });
      start({ ...event, host_id: "blocked" });
      start({ ...event, host_id: "missing" });
      start({ ...event, entity_type: 1 });
      start({ ...event, status: 1 });
      live("VOICE_STATE_UPDATE", { ...invite, channel_id: "voice", request_to_speak_timestamp: null });
      start(event);
      live("VOICE_STATE_UPDATE", { ...invite, channel_id: null });
      expect(AppService.notify).not.toHaveBeenCalled();
      start(event);
      start(event);
      expect(AppService.notify).toHaveBeenCalledOnce();
      expect(AppService.notify).toHaveBeenCalledWith({
        accountId: "me", guildId: "g", channelId: "voice", kind: "event", resourceId: "90", flash: false,
        title: "Your event is starting in Guild", body: '"Book club" with Friend. Join in!',
      });
      start({ ...event, status: 1 });
      start(event);
      start({ ...event, channel_id: "stage", id: "92", entity_type: 1 });
      start(external);
      expect(AppService.notify).toHaveBeenCalledTimes(4);
      expect(AppService.notify).toHaveBeenLastCalledWith({
        accountId: "me", guildId: "g", kind: "event", resourceId: "91", flash: false,
        title: "Your event is starting in Guild", body: '"Book club". Join in!',
      });
      emit("CHANNEL_UPDATE", { id: "voice", permission_overwrites: denyConnect });
      start({ ...event, id: "93" });
      emit("GUILD_DELETE", { id: "g" });
      start({ ...external, id: "94" });
      expect(AppService.notify).toHaveBeenCalledTimes(4);
    });

    test("quiet mode, DND, desktop preferences and Streamer Mode apply to live announcements", async () => {
      const { useStreamerMode } = await import("@/views/settings/streamerMode");
      const { mergeSettingsLocal } = await import("./userSettings");
      const saved = useStreamerMode.getState();
      const prefs = n.getNotificationSettings();
      try {
        mergeSettingsLocal({ status: { status: "dnd" } });
        live("STAGE_INSTANCE_UPDATE", stage);
        mergeSettingsLocal({ status: { status: "online" }, notifications: { quietMode: true } });
        live("VOICE_STATE_UPDATE", invite);
        mergeSettingsLocal({ notifications: { quietMode: false } });
        n.setNotificationSettings({ desktopType: "NEVER" });
        live("GUILD_SCHEDULED_EVENT_UPDATE", external);
        n.setNotificationSettings({ desktopType: "ALL" });
        useStreamerMode.setState({ enabled: true, disableNotifications: true });
        live("GUILD_SCHEDULED_EVENT_UPDATE", event);
        expect(AppService.notify).not.toHaveBeenCalled();
        useStreamerMode.setState({ disableNotifications: false, hideInstantInvites: true });
        live("GUILD_SCHEDULED_EVENT_UPDATE", { ...external, name: "Join https://discord.gg/example" });
        expect(AppService.notify).toHaveBeenCalledOnce();
        expect(vi.mocked(AppService.notify).mock.calls[0][0].body).not.toContain("discord.gg/example");
      } finally {
        useStreamerMode.setState(saved, true);
        n.setNotificationSettings(prefs);
      }
    });
  });

  function reaction(channel: string, extra: Partial<Message> = {}) {
    return {
      message: msg(channel, { author: user("me"), ...extra }), reactor_user_id: "other",
      title: "Friend", body: "Reacted to your message", tracking_type: "reaction",
    };
  }

  test("reaction banners use the original message and respect live changes to the account preference", async () => {
    const { mergeSettingsLocal } = await import("./userSettings");
    const stop = n.startNotifications();
    const event = reaction("general");
    const dm = reaction("dm");
    try {
      emit("GUILD_ROLE_UPDATE", { guild_id: "g", role: { id: "g", permissions: "68608" } });
      emit("MESSAGE_REACTION_ADD", { message_id: event.message.id, channel_id: "general", user_id: "other", emoji: { name: "heart" } });
      expect(AppService.notify).not.toHaveBeenCalled();
      emit("REACTION_NOTIFICATION_SENT", event);
      expect(AppService.notify).toHaveBeenCalledWith({
        accountId: "me", messageId: event.message.id, channelId: "general", kind: "reaction", flash: false, title: event.title, body: event.body,
      });
      mergeSettingsLocal({ notifications: { reactionNotifications: "ONLY_DMS" } });
      emit("REACTION_NOTIFICATION_SENT", event);
      select(null, "dm");
      emit("REACTION_NOTIFICATION_SENT", dm);
      expect(AppService.notify).toHaveBeenCalledOnce();
      setWindowFocused(false);
      emit("REACTION_NOTIFICATION_SENT", dm);
      expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ channelId: "dm", messageId: dm.message.id, flash: true }));
      mergeSettingsLocal({ notifications: { reactionNotifications: "NOTIFICATIONS_DISABLED" } });
      emit("REACTION_NOTIFICATION_SENT", dm);
      expect(AppService.notify).toHaveBeenCalledTimes(2);
    } finally {
      stop();
      setWindowFocused(true);
    }
    emit("REACTION_NOTIFICATION_SENT", reaction("dm"));
    expect(AppService.notify).toHaveBeenCalledTimes(2);
  });

  test("a focused split thread suppresses both message and reaction banners", async () => {
    const router = await import("@/router");
    const route = vi.spyOn(router, "getRoute").mockReturnValue({ name: "channel", guildId: "g", channelId: "general", threadId: "thread", messageId: null });
    const stop = n.startNotifications();
    try {
      select("g", "general");
      emit("GUILD_ROLE_UPDATE", { guild_id: "g", role: { id: "g", permissions: "68608" } });
      emit("MESSAGE_CREATE", msg("thread"));
      emit("REACTION_NOTIFICATION_SENT", reaction("thread"));
      expect(AppService.notify).not.toHaveBeenCalled();
      setWindowFocused(false);
      emit("MESSAGE_CREATE", msg("thread"));
      emit("REACTION_NOTIFICATION_SENT", reaction("thread"));
      expect(AppService.notify).toHaveBeenCalledTimes(2);
    } finally {
      stop();
      setWindowFocused(true);
      route.mockRestore();
    }
  });

  test("reaction previews require access to history and follow current privacy settings", async () => {
    const { useStreamerMode } = await import("@/views/settings/streamerMode");
    const original = useStreamerMode.getState();
    const stop = n.startNotifications();
    try {
      const guild = reaction("general");
      emit("REACTION_NOTIFICATION_SENT", guild);
      expect(AppService.notify).not.toHaveBeenCalled();
      emit("GUILD_ROLE_UPDATE", { guild_id: "g", role: { id: "g", permissions: "68608" } });
      emit("REACTION_NOTIFICATION_SENT", guild);
      expect(AppService.notify).toHaveBeenCalledOnce();
      emit("CHANNEL_UPDATE", { id: "general", nsfw: true });
      emit("REACTION_NOTIFICATION_SENT", guild);
      emit("REACTION_NOTIFICATION_SENT", { ...reaction("dm"), reactor_user_id: "blocked" });
      emit("REACTION_NOTIFICATION_SENT", reaction("dm", { author: user("other") }));
      emit("REACTION_NOTIFICATION_SENT", reaction("dm", { flags: 64 }));
      emit("REACTION_NOTIFICATION_SENT", reaction("dm", { guild_id: "g" }));
      useStreamerMode.setState({ enabled: true, disableNotifications: true });
      emit("REACTION_NOTIFICATION_SENT", reaction("dm"));
      expect(AppService.notify).toHaveBeenCalledOnce();
      useStreamerMode.setState({ disableNotifications: false, hideInstantInvites: true });
      emit("REACTION_NOTIFICATION_SENT", { ...reaction("dm"), body: "Join https://discord.gg/example" });
      expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ body: "Join [Invite link]" }));
      emit("CHANNEL_UPDATE", { id: "dm", is_message_request: true });
      emit("REACTION_NOTIFICATION_SENT", reaction("dm"));
      expect(AppService.notify).toHaveBeenCalledTimes(2);
    } finally {
      stop();
      useStreamerMode.setState(original, true);
    }
  });

  test("reading a channel here or elsewhere removes its notifications", async () => {
    vi.mocked(AppService.notifiedChannels).mockResolvedValueOnce({ loose: "" });
    vi.mocked(AppService.clearNotifications).mockClear();
    const stop = n.startNotifications();
    try {
      setWindowFocused(false);
      const first = msg("dm"), second = msg("dm");
      emit("MESSAGE_CREATE", first);
      emit("MESSAGE_CREATE", second);
      await vi.waitFor(() => expect(AppService.notify).toHaveBeenCalledTimes(2));
      emit("MESSAGE_ACK", { channel_id: "dm", message_id: first.id });
      await Promise.resolve();
      expect(AppService.clearNotifications).not.toHaveBeenCalled();
      emit("MESSAGE_ACK", { channel_id: "dm", message_id: second.id });
      await vi.waitFor(() => expect(AppService.clearNotifications).toHaveBeenCalledWith("me", "dm"));
      expect(AppService.clearNotifications).toHaveBeenCalledOnce();
      select("g", "loose");
      setWindowFocused(true);
      emit("MESSAGE_CREATE", msg("general"));
      await vi.waitFor(() => expect(AppService.clearNotifications).toHaveBeenCalledWith("me", "loose"));
    } finally {
      stop();
    }
  });

  test("a message read in an unfocused window keeps its notification until the window is focused", async () => {
    const router = await import("@/router");
    const route = vi.spyOn(router, "getRoute").mockReturnValue({ name: "channel", guildId: null, channelId: "dm", threadId: null, messageId: null });
    vi.mocked(AppService.clearNotifications).mockClear();
    const stop = n.startNotifications();
    try {
      select(null, "dm");
      emit("LOAD_MESSAGES_SUCCESS", { channelId: "dm", messages: [], kind: "initial", limit: 50 });
      emit("MESSAGE_ACK", { channel_id: "dm", message_id: msg("dm").id });
      setAtBottom("dm", true);
      setAlwaysMarkRead(true);
      setWindowFocused(false);
      emit("MESSAGE_CREATE", msg("dm"));
      expect(hasUnread("dm")).toBe(false);
      expect(AppService.notify).toHaveBeenCalledOnce();
      await vi.mocked(AppService.notify).mock.results[0].value;
      expect(AppService.clearNotifications).not.toHaveBeenCalled();
      setWindowFocused(true);
      emit("MESSAGE_CREATE", msg("general"));
      await vi.waitFor(() => expect(AppService.clearNotifications).toHaveBeenCalledWith("me", "dm"));
    } finally {
      stop();
      setAtBottom("dm", false);
      setAlwaysMarkRead(false);
      setWindowFocused(true);
      route.mockRestore();
    }
  });

  test("a message that arrives again after a reconnect alerts once", () => {
    const m = msg("dm");
    n.handleMessageCreate(m);
    n.handleMessageCreate({ ...m });
    expect(AppService.notify).toHaveBeenCalledOnce();
  });

  test("a notification belongs to the recipient rather than the message author", () => {
    const m = msg("general");
    n.handleMessageCreate(m);
    expect(AppService.notify).toHaveBeenCalledWith(expect.objectContaining({ accountId: "me", channelId: "general", messageId: m.id }));
  });

  test("only background notifications request a flash and an unavailable service gets no preview", async () => {
    const { useSettingsRuntime, recordBoot } = await import("@/views/settings/runtime");
    const { appCall } = await import("@/platform/mock/app");
    const boot = appCall("Boot", []) as BootInfo;
    const original = useSettingsRuntime.getState();
    try {
      n.handleMessageCreate(msg("general"));
      expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ flash: false, body: "hello" }));
      setWindowFocused(false);
      recordBoot({ ...boot, desktopNotifications: false });
      n.handleMessageCreate(msg("general"));
      expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ flash: true, title: "", body: "" }));
      n.setNotificationSettings({ taskbarFlash: false });
      n.handleMessageCreate(msg("general"));
      expect(AppService.notify).toHaveBeenCalledTimes(2);
      recordBoot({ ...boot, desktopNotifications: true });
      n.handleMessageCreate(msg("general"));
      expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ flash: false, body: "hello" }));
    } finally {
      useSettingsRuntime.setState(original);
      n.setNotificationSettings({ taskbarFlash: true });
      setWindowFocused(true);
    }
  });

  test("short PTT presses play both cues independently of message throttling and sound preferences", () => {
    const sounds: string[] = [];
    vi.stubGlobal("Audio", class {
      constructor(private url: string) {}
      async play() { sounds.push(this.url); }
    });
    const settings = n.getNotificationSettings();
    try {
      n.playSound(n.MESSAGE_SOUND);
      n.playSound("ptt_start");
      n.playSound("ptt_stop");
      n.playSound(n.MESSAGE_SOUND);
      expect(sounds).toHaveLength(3);
      expect(sounds[1]).not.toBe(sounds[2]);
      n.setNotificationSettings({ disabledSounds: ["ptt_start"] });
      n.playSound("ptt_start");
      n.playSound("ptt_stop");
      expect(sounds.slice(3)).toEqual([sounds[2]]);
      n.setNotificationSettings({ disableAllSounds: true });
      n.playSound("ptt_stop");
      expect(sounds).toHaveLength(4);
    } finally {
      n.setNotificationSettings(settings);
      vi.unstubAllGlobals();
    }
  });

  test("desktop notifications off only plays the sound", () => {
    n.setNotificationSettings({ desktopType: "NEVER" });
    n.handleMessageCreate(msg("general"));
    expect(AppService.notify).not.toHaveBeenCalled();
    n.setNotificationSettings({ desktopType: "ALL" });
  });

  test("downtime reminders use an account-only desktop target and obey reminder and current downtime gates", () => {
    const preferences = n.getNotificationSettings();
    const stop = n.startNotifications();
    const notify = vi.mocked(AppService.notify);
    notify.mockClear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 5, 8, 45));
    try {
      n.setNotificationSettings({ desktopType: "ALL", screenDowntimeReminder: false });
      emit("RESTRICTED_HOURS_WARNING", { title: "Downtime starts in 15 minutes", subtitle: "Monday morning" });
      expect(notify).not.toHaveBeenCalled();
      n.setNotificationSettings({ screenDowntimeReminder: true });
      emit("RESTRICTED_HOURS_WARNING", { title: "Downtime starts in 15 minutes", subtitle: "Monday morning" });
      expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "restricted-hours", accountId: "me", title: "Downtime starts in 15 minutes", body: "Monday morning" }));
      expect(notify.mock.calls[0][0]).not.toHaveProperty("channelId");
      emit("USER_UPDATE", { id: "me", restricted_schedule: { rules: [{ rule_id: "self", label: "", days: [1], enabled: true,
        start_time: { hours: 8, minutes: 0 }, end_time: { hours: 9, minutes: 0 } }] } });
      emit("RESTRICTED_HOURS_WARNING", { title: "Downtime starts in 15 minutes", subtitle: "Monday morning" });
      expect(notify).toHaveBeenCalledTimes(1);
    } finally {
      stop();
      n.setNotificationSettings(preferences);
      vi.useRealTimers();
    }
  });

  test("release alerts follow desktop preferences, quiet mode, DND and streaming", async () => {
    const { useStreamerMode } = await import("@/views/settings/streamerMode");
    const { mergeSettingsLocal } = await import("./userSettings");
    const saved = useStreamerMode.getState();
    const prefs = n.getNotificationSettings();
    const alerts = vi.mocked(AppService.setReleaseAlerts);
    alerts.mockClear();
    const stop = n.startNotifications();
    try {
      await vi.waitFor(() => expect(alerts).toHaveBeenLastCalledWith("me", true, true));
      n.setNotificationSettings({ taskbarFlash: false });
      await vi.waitFor(() => expect(alerts).toHaveBeenLastCalledWith("me", true, false));
      n.setNotificationSettings({ desktopType: "NEVER" });
      await vi.waitFor(() => expect(alerts).toHaveBeenLastCalledWith("me", false, false));
      mergeSettingsLocal({ status: { status: "dnd" } });
      n.setNotificationSettings({ desktopType: "ALL" });
      mergeSettingsLocal({ notifications: { quietMode: true }, status: { status: "online" } });
      useStreamerMode.setState({ enabled: true, disableNotifications: true });
      mergeSettingsLocal({ notifications: { quietMode: false } });
      useStreamerMode.setState({ disableNotifications: false });
      await vi.waitFor(() => expect(alerts).toHaveBeenLastCalledWith("me", true, false));
      expect(alerts).toHaveBeenCalledTimes(4);
      useStreamerMode.setState({ disableNotifications: true });
      await vi.waitFor(() => expect(alerts).toHaveBeenLastCalledWith("me", false, false));
    } finally {
      stop();
      useStreamerMode.setState(saved, true);
      n.setNotificationSettings(prefs);
    }
  });

  test("a queued alert preference cannot re-enable notifications after teardown", async () => {
    const alerts = vi.mocked(AppService.setReleaseAlerts);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    let enabled = false;
    alerts.mockClear().mockImplementation(async (_, allow) => {
      if (allow) await pending;
      enabled = allow;
    });
    try {
      const stop = n.startNotifications();
      stop();
      await vi.waitFor(() => expect(alerts).toHaveBeenCalledWith("me", true, true));
      finish();
      await vi.waitFor(() => expect(alerts).toHaveBeenCalledWith("me", false, false));
      expect(enabled).toBe(false);
    } finally {
      finish();
      alerts.mockReset();
    }
  });

  test("the badge settings hide the number and the dot separately", () => {
    emit("MESSAGE_CREATE", msg("general", mentionMe));
    expect(n.computeBadge()).toBeGreaterThan(0);
    try {
      n.setNotificationSettings({ disableMentionBadge: true });
      expect(n.computeBadge()).toBe(-1);
      n.setNotificationSettings({ disableUnreadBadge: true });
      expect(n.computeBadge()).toBe(0);
      n.setNotificationSettings({ disableMentionBadge: false });
      expect(n.computeBadge()).toBeGreaterThan(0);
    } finally {
      n.setNotificationSettings({ disableMentionBadge: false, disableUnreadBadge: false });
    }
  });

  test("the dock drops and restores mentions when a membership update changes access", async () => {
    emit("CHANNEL_UPDATE", { id: "general", permission_overwrites: [
      { id: "g", type: 0, deny: "1024", allow: "0" },
      { id: "r1", type: 0, deny: "0", allow: "1024" },
    ] });
    emit("MESSAGE_CREATE", msg("general", mentionMe));
    const stop = n.startNotifications();
    try {
      await Promise.resolve();
      expect(AppService.setBadge).toHaveBeenLastCalledWith(2);
      emit("GUILD_MEMBER_UPDATE", { guild_id: "g", user_id: "me", roles: [] });
      await Promise.resolve();
      expect(AppService.setBadge).toHaveBeenLastCalledWith(1);
      emit("GUILD_MEMBER_UPDATE", { guild_id: "g", user_id: "me", roles: ["r1"] });
      await Promise.resolve();
      expect(AppService.setBadge).toHaveBeenLastCalledWith(2);
    } finally {
      stop();
    }
  });

  test("the dock counts only channels promoted by a ping, including their earlier low mentions", () => {
    emit("RELATIONSHIP_REMOVE", { id: "friend-req" });
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 48 });
    emit("MESSAGE_CREATE", msg("general"));
    emit("MESSAGE_CREATE", msg("thread"));
    expect(getGuildUnreadState("g")).toMatchObject({ mentionCount: 2, highImportanceMentionCount: 0 });
    expect(n.computeBadge()).toBe(-1);
    emit("MESSAGE_CREATE", msg("general", { mention_roles: ["r1"] }));
    emit("MESSAGE_CREATE", msg("general"));
    expect(getGuildUnreadState("g")).toMatchObject({ mentionCount: 4, highImportanceMentionCount: 3 });
    expect(n.computeBadge()).toBe(3);
    ackChannel("general", { local: true });
    expect(n.computeBadge()).toBe(-1);
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 16 });
    emit("MESSAGE_CREATE", msg("thread"));
    expect(getChannelUnreadState("thread")).toMatchObject({ mentionCount: 1, highImportanceMentionCount: 0 });
  });

  test("a channel mute stops low mentions and inherited thread levels also honor category mutes", () => {
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 32 });
    const settings = (id: string) => emit("USER_GUILD_SETTINGS_UPDATE", {
      guild_id: "g", message_notifications: 1, channel_overrides: [{ channel_id: "cat", message_notifications: 0, muted: id === "cat" },
        { channel_id: "general", message_notifications: 3, muted: id === "general" }],
    });
    settings("cat");
    emit("MESSAGE_CREATE", msg("general"));
    emit("MESSAGE_CREATE", msg("thread"));
    expect(getGuildUnreadState("g")).toEqual({ unread: false, mentionCount: 1, highImportanceMentionCount: 0 });
    settings("general");
    emit("MESSAGE_CREATE", msg("general"));
    emit("THREAD_MEMBER_UPDATE", { id: "thread", flags: 2, user_id: "me", join_timestamp: "2026-01-01T00:00:00Z" });
    emit("MESSAGE_CREATE", msg("thread"));
    expect(getChannelUnreadState("thread").mentionCount).toBe(1);
    emit("MESSAGE_CREATE", msg("general", mentionMe));
    expect(getGuildUnreadState("g")).toMatchObject({ mentionCount: 3, highImportanceMentionCount: 2 });
  });

  test("a mute-only override follows changes to the server default unless a level is set", () => {
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 32 });
    emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "g", message_notifications: 3, channel_overrides: [{ channel_id: "general", muted: false }] });
    emit("MESSAGE_CREATE", msg("general"));
    emit("GUILD_UPDATE", { id: "g", default_message_notifications: 1 });
    emit("MESSAGE_CREATE", msg("general"));
    expect(getGuildUnreadState("g").mentionCount).toBe(1);
    emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "g", message_notifications: 0 });
    emit("MESSAGE_CREATE", msg("general"));
    expect(getGuildUnreadState("g").mentionCount).toBe(2);
  });

  test.each([true, false])("DM mute (global: %s) counts pings but skips blocked authors and group departures", (global) => {
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 32 });
    emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, muted: global, channel_overrides: global ? [] : [{ channel_id: "dm", muted: true }] });
    emit("MESSAGE_CREATE", msg("dm"));
    emit("MESSAGE_CREATE", msg("dm", { ...mentionMe, author: user("blocked") }));
    expect(getPrivateMentionCount()).toBe(0);
    emit("MESSAGE_CREATE", msg("dm", mentionMe));
    expect(getPrivateMentionCount()).toBe(1);
    emit("CHANNEL_UPDATE", { id: "dm", type: 3 });
    emit("MESSAGE_CREATE", msg("dm", { ...mentionMe, type: 2 }));
    expect(getPrivateMentionCount()).toBe(1);
  });

  test("voice, stage, restricted posts and ignored authors do not add all-message badges", () => {
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 32 });
    for (const type of [2, 13]) {
      emit("CHANNEL_UPDATE", { id: "loose", type });
      emit("MESSAGE_CREATE", msg("loose"));
    }
    emit("CHANNEL_UPDATE", { id: "general", nsfw: true });
    emit("MESSAGE_CREATE", msg("thread", mentionMe));
    emit("CHANNEL_UPDATE", { id: "general", nsfw: false });
    emit("RELATIONSHIP_ADD", { id: "other", type: 1, user_ignored: true });
    emit("MESSAGE_CREATE", msg("general"));
    emit("MESSAGE_CREATE", msg("general", mentionMe));
    expect(getGuildUnreadState("g").mentionCount).toBe(0);
  });

  test("badge is mentions plus pending friend requests, or a dot for plain unreads", () => {
    expect(n.computeBadge()).toBe(1);
    emit("MESSAGE_CREATE", msg("general", mentionMe));
    expect(n.computeBadge()).toBe(2);
    emit("RELATIONSHIP_REMOVE", { id: "friend-req" });
    ackChannel("general", { local: true });
    emit("MESSAGE_CREATE", msg("general"));
    expect(n.computeBadge()).toBe(-1);
    n.setNotificationSettings({ disableUnreadBadge: true });
    expect(n.computeBadge()).toBe(0);
    n.setNotificationSettings({ disableUnreadBadge: false });
  });
});

