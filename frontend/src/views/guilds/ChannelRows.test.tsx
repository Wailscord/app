import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { emit, getChannel, getGuild } from "@/stores";
import { AccountFlags, GuildFlags } from "@/stores/userGuildSettings";
import { Permissions as P } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { ChannelRow } from "./ChannelRows";

vi.mock("@/platform/native", () => ({ isMock: false, AppService: {}, DiscordService: {}, NativeEvents: {}, proxied: (s: string) => s }));

const read = idFromTimestamp(Date.UTC(2026, 2, 1)), latest = idFromTimestamp(Date.UTC(2026, 2, 2));
const user = { id: "1", username: "nova", discriminator: "0", avatar: null };

function ready(muted: string[], mentions = 0, flags = 0) {
  emit("READY", { user, session_id: "local", auth_session_id_hash: "account", private_channels: [],
    notification_settings: { flags: AccountFlags.USE_NEW_NOTIFICATIONS },
    user_guild_settings: [{ guild_id: "10", muted: muted.includes("10"), message_notifications: 0, flags,
      channel_overrides: muted.map((id) => ({ channel_id: id, muted: true, mute_config: null, message_notifications: 3 })) }],
    read_state: [{ id: "12", last_message_id: read, mention_count: mentions }],
    guilds: [{ id: "10", owner_id: "2", features: [], joined_at: "2026-01-01T00:00:00Z", roles: [{ id: "10", permissions: String(P.VIEW_CHANNEL) }],
      members: [{ user_id: "1", roles: [] }], channels: [
        { id: "11", type: ChannelType.GUILD_CATEGORY, name: "Text" },
        { id: "12", type: ChannelType.GUILD_TEXT, name: "general", parent_id: "11", last_message_id: latest },
      ] }] });
}

function row() {
  const channel = getChannel("12"), guild = getGuild("10");
  assert(channel && guild);
  return renderToStaticMarkup(<ChannelRow channel={channel} guild={guild} />);
}

afterEach(() => emit("LOGOUT", null));

test.each([["alone", ["12"]], ["in a muted server", ["10", "12"]]])("a muted channel %s is dimmed without a marker", (_kind, muted) => {
  ready(muted);
  const html = row();
  expect(html).toContain("ch_modeMuted");
  expect(html).not.toContain("ch_unread");
});

test.each([["nothing", []], ["the server", ["10"]], ["the category", ["11"]]])("a channel with new messages is marked when %s is muted", (_kind, muted) => {
  ready(muted);
  const html = row();
  expect(html).toContain("ch_modeUnreadImportant");
  expect(html).toContain("ch_unread ch_unreadImportant");
});

test("a server that only counts mentions marks new messages in gray until someone mentions you", () => {
  ready([], 0, GuildFlags.UNREADS_ONLY_MENTIONS);
  const html = row();
  expect(html).toContain('class="ch_unread"');
  expect(html).toContain('data-unread="false"');
  expect(html).not.toContain("ch_modeUnreadImportant");
  ready([], 2, GuildFlags.UNREADS_ONLY_MENTIONS);
  expect(row()).toContain("ch_unread ch_unreadImportant");
  expect(row()).toContain("mb_mentionsBadge");
});
