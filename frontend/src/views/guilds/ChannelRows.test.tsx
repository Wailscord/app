import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { emit, getChannel, getGuild } from "@/stores";
import { Permissions as P } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { ChannelRow } from "./ChannelRows";

vi.mock("@/platform/native", () => ({ isMock: false, AppService: {}, DiscordService: {}, NativeEvents: {}, proxied: (s: string) => s }));

const read = idFromTimestamp(Date.UTC(2026, 2, 1)), latest = idFromTimestamp(Date.UTC(2026, 2, 2));
const user = { id: "1", username: "nova", discriminator: "0", avatar: null };

function ready(muted: string[], mentions = 0) {
  emit("READY", { user, session_id: "local", auth_session_id_hash: "account", private_channels: [],
    user_guild_settings: [{ guild_id: "10", muted: muted.includes("10"), message_notifications: 0,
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

test.each([["channel", "12"], ["category", "11"]])("a muted %s dims its row", (_kind, id) => {
  ready([id]);
  expect(row()).toContain("ch_modeMuted");
});

test("a muted server leaves its channels undimmed without marking them unread", () => {
  ready([]);
  expect(row()).toContain("ch_modeUnreadImportant");
  ready(["10"]);
  const html = row();
  expect(html).not.toContain("ch_mode");
  expect(html).not.toContain("ch_unread");
  ready(["10"], 2);
  expect(row()).not.toContain("ch_mode");
  expect(row()).toContain("mb_mentionsBadge");
  ready(["10", "12"]);
  expect(row()).toContain("ch_modeMuted");
});
