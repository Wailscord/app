import { setImmediate } from "node:timers/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { Message, MessageReference } from "@/discord/types";
import { emit, getChannel, getGuild, getMessage, useChannelStore, useGuildStore, useUserStore } from "@/stores";
import { useBasicGuilds, watchBasicGuild } from "@/stores/basicGuilds";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { Permissions } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { ForwardOrigin } from "./ForwardOrigin";
import { MessageAccessories } from "./MessageAccessories";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (s: string) => s }));
const sender = { id: "2", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
const recipient = { ...sender, id: "3", username: "kai", global_name: "Kai" };
const original = { type: 1, guild_id: "10", channel_id: "12", message_id: idFromTimestamp(+new Date(2024, 7, 17, 14)) } as const;
const text = { id: "12", guild_id: "10", type: 0, name: "announcements" };
const permissions = String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY);
const states = [useChannelStore, useGuildStore, useUserStore, useMessageStore, useLurkingStore, useRelationshipStore, useBasicGuilds];
function ready(reference: MessageReference = original, dm = false) {
  const channelId = dm ? "40" : "11";
  const message: Message = {
    id: "1510000000000000000", type: 0, channel_id: channelId, guild_id: dm ? undefined : "10", author: sender,
    timestamp: "2026-03-04T20:00:00Z", edited_timestamp: null, content: "", tts: false, pinned: false, embeds: [], attachments: [],
    mentions: [], mention_roles: [], mention_everyone: false, message_reference: reference,
    message_snapshots: [{ message: { content: "Snapshot text", timestamp: "2022-01-03T20:00:00Z" } }],
  };
  emit("READY", { user: { ...sender, id: "1" }, users: [sender, recipient], session_id: "s", auth_session_id_hash: "login",
    private_channels: [{ id: "40", type: 1, recipient_ids: ["2"] }, { id: "41", type: 1, recipient_ids: ["3"] },
      { id: "42", type: 1, recipient_ids: ["3"], is_message_request: true }, { id: "43", type: 3, name: "Weekend", recipient_ids: ["2", "3"] }],
    guilds: [{ id: "10", name: "The Lounge", owner_id: "7", roles: [{ id: "10", permissions }],
      channels: [{ ...text, id: "11", name: "general" }, text, { ...text, id: "13", name: "Voice", type: 2 }],
      threads: [{ id: "14", name: "planning", type: 11, parent_id: "12" }] },
    { id: "20", name: "Workshop", owner_id: "7", roles: [{ id: "20", permissions }], channels: [{ id: "21", type: 0, name: "projects" }] }],
    cached_messages: { [channelId]: [message] } });
  const loaded = getMessage(channelId, message.id);
  assert(loaded);
  return loaded;
}
function render(message: Message, preview = false) {
  const channel = getChannel(message.channel_id);
  assert(channel);
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} preview={preview} spoilerEmbeds={false} onStickerMenu={vi.fn()} />);
}
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  useStreamerMode.setState({ enabled: false });
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
});

test("a forwarded component embed displays its layout but never enables the original app's buttons", () => {
  const message = ready();
  const embeds = [{ type: "components", components: [{ type: 17, components: [
    { type: 10, content: "Tournament **rules**" }, { type: 1, components: [{ type: 2, label: "Join team", custom_id: "do_not_echo" }] },
  ] }] }];
  const show = (flags: number, inner: number) => render({ ...message, flags, message_snapshots: [{ message: { embeds, flags: inner } }] });
  const html = show(0, 0);
  expect(html).toContain("Tournament <strong>rules</strong>");
  expect(html).toMatch(/<button[^>]*disabled[^>]*>[^]*?Join team/);
  expect(html).not.toContain("do_not_echo");
  expect(show(4, 0)).not.toContain("Tournament");
  expect(show(0, 4)).not.toContain("Tournament");
});

test("same-server attribution uses the original snowflake, not either rendered timestamp", () => {
  const message = ready();
  const html = render(message);
  expect(html).toContain("Message originally sent in #announcements at 08/17/2024");
  expect(render(message, true)).not.toContain("forwardedOrigin");
  expect(render(ready({ ...original, channel_id: "13" }))).toContain("sent in Voice at");
  expect(render(ready({ ...original, channel_id: "14" }))).toContain("&quot;planning&quot;");
  expect(render(ready({ ...original, channel_id: "15" }))).toContain("sent in The Lounge at");
  expect(render(ready({ ...original, guild_id: "20", channel_id: "21" }))).toContain("sent in Workshop at");
  expect(render(ready({ ...original, guild_id: "20", channel_id: "21" }), true)).not.toContain("projects");
});

test("missing access, mismatched channels, stale messages and malformed references have no origin", () => {
  const message = ready();
  emit("CHANNEL_UPDATE", { ...text, permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  expect(render(message)).not.toContain("forwardedOrigin");
  ready();
  expect(render(message)).not.toContain("forwardedOrigin");
  for (const invalid of [{ channel_id: "21" }, { guild_id: undefined }, { type: 0 } as const, { channel_id: "0" },
    { message_id: "../1" }, { message_id: undefined }, { guild_id: "18446744073709551616" }]) {
    expect(render(ready({ ...original, ...invalid }))).not.toContain("forwardedOrigin");
  }
  const active = ready();
  useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  expect(render(active)).not.toContain("forwardedOrigin");
});

test("a DM origin is shown only in an accessible conversation, never a guild, hidden inbox or blocked thread", () => {
  const dm = { ...original, guild_id: undefined, channel_id: "41" };
  expect(render(ready(dm))).not.toContain("@Kai");
  expect(render(ready(dm, true))).toContain("sent in @Kai at");
  expect(render(ready({ ...dm, channel_id: "43" }, true))).toContain("sent in Weekend at");
  expect(render(ready({ ...dm, channel_id: "42" }, true))).not.toContain("forwardedOrigin");
  const active = ready(dm, true);
  emit("RELATIONSHIP_ADD", { type: 2, id: recipient.id, user: recipient });
  expect(render(active)).not.toContain("forwardedOrigin");
});

test("basic identities coalesce without loading channels or creating membership", async () => {
  const row = ready({ ...original, guild_id: "30", channel_id: "31" });
  const icon = "a_" + "f".repeat(32);
  request.mockResolvedValue({ status: 200, body: { id: "30", name: "Public Hub", icon, description: "Not part of this preview" } });
  watchBasicGuild("30", () => true);
  watchBasicGuild("30", () => true);
  watchBasicGuild("20", () => true);
  watchBasicGuild("40", () => false);
  await setImmediate();
  expect(request).toHaveBeenCalledExactlyOnceWith("GET", "/guilds/30/basic", null, undefined);
  expect(useBasicGuilds.getState().guilds.get("30")).toEqual({ id: "30", name: "Public Hub", icon });
  expect(getGuild("30")).toBeUndefined();
  const html = render(row);
  expect(html).toContain("sent in Public Hub at");
  expect(html).toContain(`/icons/30/${icon}.`);
  expect(html).not.toContain(".gif");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  expect(render(row)).not.toContain("Public Hub");
});

test("an invalid response, a hidden source or a replaced login cannot introduce a public identity", async () => {
  const row = ready({ ...original, guild_id: "30", channel_id: "31" });
  request.mockResolvedValueOnce({ status: 200, body: { id: "31", name: "Wrong" } });
  watchBasicGuild("30", () => true);
  await setImmediate();
  watchBasicGuild("30", () => true);
  expect(request).toHaveBeenCalledOnce();
  expect(renderToStaticMarkup(<ForwardOrigin message={row} />)).toBe("");
  let visible = true;
  request.mockResolvedValue({ status: 200, body: { id: "32", name: "Old" } });
  watchBasicGuild("32", () => visible);
  await Promise.resolve();
  visible = false;
  await setImmediate();
  expect(useBasicGuilds.getState().guilds.has("32")).toBe(false);
  watchBasicGuild("32", () => true);
  await Promise.resolve();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  await setImmediate();
  expect(useBasicGuilds.getState().guilds.size).toBe(0);
});
