import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { emit } from "./dispatcher";
import { webVisibleChannel } from "./webPresence";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (url: string) => url }));

const guildId = "50", text: Channel = { id: "60", name: "general", type: ChannelType.GUILD_TEXT, guild_id: guildId };
const open = String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY);
const rolloutHash = murmurhash3("2026-10-pinot-admin");

function visible(channel: Channel, { features = [], permissions = open, rollout = true, parent = text }: { features?: string[]; permissions?: string; rollout?: boolean; parent?: Channel } = {}) {
  emit("READY", { user: { id: "9", username: "Tester", discriminator: "0", avatar: null }, apex_experiments: { assignments: { 1: { 9: { assignments: [[rolloutHash, 0, 8]] } } } },
    guilds: [{ id: guildId, name: "Server", joined_at: "2024-01-01", owner_id: "9", features,
    experiments: { assignments: rollout ? [[rolloutHash, 1]] : [] }, channels: [parent], members: [], roles: [{ id: guildId, position: 0, permissions }] }] });
  return webVisibleChannel(channel);
}
afterEach(() => emit("LOGOUT", null));

test("only public channels of a server in the rollout count as shown on the web", () => {
  expect(visible(text)).toBe(text.id);
  expect(visible(text, { rollout: false })).toBeUndefined();
  expect(visible(text, { permissions: String(Permissions.VIEW_CHANNEL) })).toBeUndefined();
  expect(visible({ ...text, nsfw: true })).toBeUndefined();
  expect(visible({ ...text, type: ChannelType.GUILD_VOICE })).toBeUndefined();
  expect(visible({ ...text, permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] })).toBeUndefined();
});

test("a channel stays visible while one kind of content is still shown", () => {
  expect(visible({ ...text, flags: 1 << 24 })).toBe(text.id);
  expect(visible({ ...text, flags: 1 << 24 | 1 << 25 })).toBeUndefined();
  expect(visible({ ...text, flags: 1 << 24 }, { features: ["SWP_CHANNEL_MESSAGES_DISABLED"] })).toBeUndefined();
  expect(visible(text, { features: ["SWP_CHANNEL_MESSAGES_DISABLED", "SWP_CHANNEL_SUMMARIES_DISABLED"] })).toBeUndefined();
});

test("a public thread follows its parent and a private thread never counts", () => {
  const thread: Channel = { id: "61", name: "topic", type: ChannelType.PUBLIC_THREAD, guild_id: guildId, parent_id: text.id };
  expect(visible(thread)).toBe(text.id);
  expect(visible(thread, { parent: { ...text, nsfw: true } })).toBeUndefined();
  expect(visible({ ...thread, type: ChannelType.PRIVATE_THREAD })).toBeUndefined();
});
