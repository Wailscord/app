import type { ChannelOverride, UserGuildSettings } from "@/discord/types";
import { NOW } from "../util";
import { E } from "./emoji";
import { G, GUILDS, voiceMode } from "./guilds";

export function userSettingsFixture(nsfwAllowed: boolean): Record<string, unknown> {
  return {
    versions: { clientVersion: 14, dataVersion: 4217 },
    inbox: { currentTab: "INBOX_TAB_MENTIONS", viewedTutorial: true },
    guilds: { guilds: {} },
    userContent: { lastReceivedChangelogId: "1569878307770728568" },
    voiceAndVideo: { afkTimeout: 600, streamNotificationsEnabled: true },
    ...(voiceMode === "clips" && { clips: { allowVoiceRecording: true } }),
    textAndImages: {
      inlineAttachmentMedia: true,
      inlineEmbedMedia: true,
      renderEmbeds: true,
      renderReactions: true,
      animateEmoji: true,
      gifAutoPlay: true,
      convertEmoticons: true,
      messageDisplayCompact: false,
      viewNsfwGuilds: nsfwAllowed,
      viewNsfwCommands: nsfwAllowed,
      renderSpoilers: "ON_CLICK",
      explicitContentSettings: nsfwAllowed
        ? { explicitContentGuilds: "SHOW", explicitContentFriendDm: "SHOW", explicitContentNonFriendDm: "BLUR" }
        : { explicitContentGuilds: "BLUR", explicitContentFriendDm: "BLUR", explicitContentNonFriendDm: "BLOCK" },
    },
    notifications: { showInAppNotifications: true, notifyFriendsOnGoLive: true, reactionNotifications: "NOTIFICATIONS_ENABLED" },
    privacy: { friendSourceFlags: 14, defaultGuildsRestricted: false, detectPlatformAccounts: true },
    status: {
      status: "online",
      customStatus: { text: "Building Wailscord", emojiName: E.tools, expiresAtMs: "0", createdAtMs: String(NOW - 3_600_000) },
      showCurrentGame: true,
      statusCreatedAtMs: String(NOW - 7_200_000),
    },
    localization: { locale: "en-US", timezoneOffset: -60 },
    appearance: { theme: "DARK", developerMode: true, timestampHourCycle: "AUTO" },
    guildFolders: {
      folders: [
        { guildIds: [G.lounge.id] },
        { guildIds: [G.rust.id] },
        { id: "2917346122", name: "Creative", color: "15418782", guildIds: [G.pixel.id, G.lofi.id, G.cafe.id] },
        { id: "1188453240", guildIds: [G.speedrun.id, G.boardgames.id] },
        { guildIds: [G.homelab.id] },
      ],
      guildPositions: [G.lounge.id, G.rust.id, G.pixel.id, G.lofi.id, G.cafe.id, G.speedrun.id, G.boardgames.id, G.homelab.id],
    },
  };
}

function override(channelId: string, o: Partial<ChannelOverride>): ChannelOverride {
  return { channel_id: channelId, muted: false, mute_config: null, message_notifications: 3, collapsed: false, flags: 4096, ...o };
}

export function userGuildSettingsFixture(): UserGuildSettings[] {
  const base = (guildId: string | null, o: Partial<UserGuildSettings> = {}): UserGuildSettings => ({
    guild_id: guildId,
    suppress_everyone: false,
    suppress_roles: false,
    muted: false,
    mute_config: null,
    message_notifications: 1,
    flags: guildId == null ? 0 : 8192,
    mobile_push: true,
    mute_scheduled_events: false,
    hide_muted_channels: false,
    notify_highlights: 0,
    version: 1,
    channel_overrides: [],
    ...o,
  });
  const out = GUILDS.map((g) => base(g.id));
  out[0] = base(G.lounge.id, {
    channel_overrides: [
      override(G.lounge.ch.botspam, { muted: true, mute_config: { selected_time_window: -1, end_time: null } }),
      override(G.lounge.ch.cat_archive, { collapsed: true }),
      override(G.lounge.ch.announcements, { message_notifications: 0 }),
    ],
  });
  out[GUILDS.indexOf(G.pixel)] = base(G.pixel.id, {
    channel_overrides: [override(G.pixel.ch.wip, { message_notifications: 0 })],
  });
  out[GUILDS.indexOf(G.lofi)] = base(G.lofi.id, { muted: true, mute_config: { selected_time_window: -1, end_time: null } });
  out.push(base(null, { message_notifications: 0 }));
  return out;
}
