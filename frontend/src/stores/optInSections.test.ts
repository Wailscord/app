import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { idFromTimestamp } from "@/utils/snowflake";
import { emit } from "./index";
import { listedInCategory, newChannelIds, setVoiceCategoryCollapsed, suggestedChannels, voiceSection } from "./optInSections";
import { getChannel } from "./channel";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { gatewaySend: vi.fn(async () => undefined) }, proxied: (url: string) => url }));

const day = 86_400_000;
const fresh = idFromTimestamp(Date.now() - day);
const optIn = 1 << 14, listed = 1 << 12;

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  emit("READY", {
    user: { id: "1" },
    guilds: [{ id: "100", name: "Lounge", owner_id: "2", features: ["COMMUNITY"], roles: [{ id: "100", permissions: "1115136" }],
      members: [{ user: { id: "1" }, roles: [], joined_at: new Date(Date.now() - 100 * day).toISOString() }],
      channels: [
        { id: "101", type: ChannelType.GUILD_TEXT, name: "listed", position: 0 },
        { id: "102", type: ChannelType.GUILD_TEXT, name: "other", position: 1 },
        { id: fresh, type: ChannelType.GUILD_TEXT, name: "fresh", position: 2 },
        { id: "103", type: ChannelType.GUILD_VOICE, name: "voice", position: 0 },
      ] }],
    private_channels: [],
    user_guild_settings: { version: 1, partial: false, entries: [{ guild_id: "100", flags: optIn, channel_overrides: [{ channel_id: "101", flags: listed }] }] },
  });
});
afterEach(() => {
  setVoiceCategoryCollapsed("100", true);
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

test("a custom list suggests new channels and the open one, never the listed one", () => {
  expect(newChannelIds("100")).toEqual([fresh]);
  expect(suggestedChannels("100").map(({ id }) => id)).toEqual([fresh]);
  expect(suggestedChannels("100", "102").map(({ id }) => id)).toEqual(["102", fresh]);
  expect(suggestedChannels("100", "101").map(({ id }) => id)).toEqual([fresh]);
  expect(["101", "102"].map((id) => { const channel = getChannel(id); return !!channel && listedInCategory(channel, null); })).toEqual([true, false]);
});

test("voice channels fold away until someone joins or the section opens", () => {
  expect(voiceSection("100")).toEqual({ collapsed: true, groups: [] });
  emit("VOICE_STATE_UPDATE", { guild_id: "100", channel_id: "103", user_id: "2", session_id: "s" });
  expect(voiceSection("100")?.groups[0].channels.map(({ id }) => id)).toEqual(["103"]);
  emit("VOICE_STATE_UPDATE", { guild_id: "100", channel_id: null, user_id: "2", session_id: "s" });
  setVoiceCategoryCollapsed("100", false);
  expect(voiceSection("100")).toMatchObject({ collapsed: false, groups: [{ channels: [{ id: "103" }] }] });
});
