import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message, type User } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { useGuildStore } from "@/stores/guild";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { SystemMessage } from "./SystemMessage";
import { useSystemReplyContent } from "./replyCopy";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));
const actor: User = { id: "2", username: "Uma", discriminator: "0", avatar: null, global_name: null };
const target: User = { ...actor, id: "3", username: "Robin" };
const channel: Channel = { id: "8", type: ChannelType.GUILD_TEXT, guild_id: "10" };
const notice: Message = {
  id: "1582472311603200155", type: 36, channel_id: channel.id, guild_id: "10", content: "2027-01-21T19:58:00Z", author: actor,
  mentions: [], mention_roles: [], timestamp: "2026-12-15T20:00:00Z", edited_timestamp: null, tts: false,
  mention_everyone: false, attachments: [], embeds: [], pinned: false,
};

beforeEach(() => {
  emit("READY", { user: { id: "1" }, users: [actor, target], session_id: "s", auth_session_id_hash: "account", guilds: [{
    id: "10", owner_id: "1", name: "Kitchen", channels: [channel], roles: [{ id: "10", permissions: String(Permissions.VIEW_CHANNEL) }],
    features: ["COMMUNITY"], members: [{ user: target, roles: [], nick: "Baker" }],
  }] });
  for (const store of [useGuildStore, useUserStore]) Object.assign(store.getInitialState(), store.getState());
});
afterEach(() => {
  emit("LOGOUT", null);
  for (const store of [useGuildStore, useUserStore]) Object.assign(store.getInitialState(), store.getState());
});
function row(type: number, patch: Partial<Message> = {}, compact = false) {
  return renderToStaticMarkup(<SystemMessage message={{ ...notice, type, ...patch }} channel={channel} compact={compact} />);
}
function text(html: string) { return html.replaceAll(/<[^>]+>/g, ""); }
function Preview({ message, blocked }: { message: Message; blocked?: boolean }) {
  return useSystemReplyContent(message, channel, blocked ? "blocked" : null);
}

test("the actor and first mentioned member have distinct identities; incomplete targeting never blames the actor", () => {
  for (const [type, action] of [[59, "timed out"], [60, "kicked"], [61, "banned"]] as const) {
    expect(text(row(type, { mentions: [target, actor] }))).toContain(`Uma ${action} Baker`);
    expect(row(type)).toBe("");
  }
  expect(text(row(58))).toContain("Uma deleted the message");
  expect(text(row(62))).toContain("Uma resolved this flag");
  expect(row(61, { mentions: [target], channel_id: "9" })).toBe("");
});

test("AutoMod distinguishes deadlines, revocations, raid reports and resolutions without parsing untrusted markup", () => {
  expect(text(row(36))).toMatch(/Uma enabled security actions until .*2027/);
  expect(row(36)).toContain("automodAvatar");
  expect(row(36, {}, true)).not.toContain("automodAvatar");
  expect(row(36, { content: "not a deadline" })).toBe("");
  expect(text(row(37))).toContain("Uma disabled security actions.");
  expect(text(row(38))).toContain("Uma reported a raid in Kitchen.");
  expect(text(row(39))).toContain("Uma resolved an Activity Alert.");
  expect(row(39, { guild_id: "11" })).toBe("");
});

test("reply summaries name the server, use time-only output and never expose restricted or mismatched content", () => {
  const preview = renderToStaticMarkup(<Preview message={notice} />);
  expect(preview).toContain("Uma enabled security actions for Kitchen until");
  expect(preview).not.toContain("2027");
  expect(renderToStaticMarkup(<Preview message={{ ...notice, type: 37 }} />)).toContain("Uma disabled security actions for Kitchen");
  expect(renderToStaticMarkup(<Preview message={notice} blocked />)).toBe("");
  expect(renderToStaticMarkup(<Preview message={{ ...notice, guild_id: "11" }} />)).toBe("");
});

test("Discovery warnings prefer the actual channel guild and drop settings actions immediately on access loss", () => {
  expect(text(row(16))).toContain("Kitchen has failed Discovery activity requirements for 1 week");
  expect(text(row(17))).toContain("3 weeks in a row");
  expect(text(row(15))).toContain("automatically relisted");
  const removed = row(14, { message_reference: { guild_id: "99" } });
  expect(removed).toContain('href="/channels/10"');
  expect(removed).toMatch(/<button[^>]*>Server Settings<\/button>/);
  emit("GUILD_UPDATE", { id: "10", owner_id: "2" });
  expect(row(14)).not.toContain("<button");
  emit("GUILD_DELETE", { id: "10" });
  expect(text(row(14))).toContain("this server has been removed");
  expect(row(14)).not.toContain("/channels/10");
});
