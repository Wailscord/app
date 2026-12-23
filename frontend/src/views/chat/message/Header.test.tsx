import { renderToStaticMarkup } from "react-dom/server";
import { expect, onTestFinished, test } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores";
import { MessageHeader } from "./Header";

const author = { ...U.ada, display_name_styles: { font_id: 3, effect_id: 1, colors: [0xabcdef] } };
const writer = new Writer("50", null);
const guildChannel: Channel = { id: "50", guild_id: "5", type: ChannelType.GUILD_TEXT };
const member = { user_id: author.id, roles: ["6"], nick: "Juniper", joined_at: null,
  display_name_styles: { font_id: 4, effect_id: 3, colors: [0xffcc00] } };

test("a compact server header uses the member's font and role gradient, never either name color", () => {
  onTestFinished(() => emit("LOGOUT", null));
  emit("READY", { user: ME, users: [author], guilds: [{ id: "5", owner_id: ME.id, features: ["ENHANCED_ROLE_COLORS"],
    channels: [guildChannel], members: [member], roles: [{ id: "5", permissions: "66560" }, {
      id: "6", color: 0x123456, position: 1, colors: { primary_color: 0x123456, secondary_color: 0x654321, tertiary_color: null },
    }] }] });
  const html = renderToStaticMarkup(<MessageHeader message={writer.say(1, author, "Hi")} channel={guildChannel} compact active />);
  expect(html).toContain("Jellybean");
  expect(html).toContain("Juniper");
  expect(html).toContain("linear-gradient(to right, #123456, #654321, #123456)");
  expect(html).not.toMatch(/Sakura|#abcdef|#ffcc00/);
});

test("before the guild cache fills, an inline member overrides the global font and a missing override falls back", () => {
  const uncached = { ...guildChannel, guild_id: "7" };
  const message = writer.say(1, author, "Hi", { member });
  const html = renderToStaticMarkup(<MessageHeader message={message} channel={uncached} compact={false} active />);
  expect(html).toContain("Jellybean");
  expect(html).not.toMatch(/Sakura|#abcdef|#ffcc00/);
  const inherited = { ...message, member: { ...member, display_name_styles: null } };
  const fallback = renderToStaticMarkup(<MessageHeader message={inherited} channel={uncached} compact={false} active />);
  expect(fallback).toContain("Sakura");
  expect(fallback).not.toMatch(/Jellybean|#abcdef|#ffcc00/);
});

test("private message names keep their font at rest and reveal color only while active", () => {
  const channel: Channel = { id: "50", type: ChannelType.DM };
  const message = writer.say(1, author, "Hi");
  const render = (active: boolean) => renderToStaticMarkup(<MessageHeader message={message} channel={channel} compact active={active} />);
  expect(render(false)).toContain("Sakura");
  expect(render(false)).not.toContain("#abcdef");
  expect(render(true)).toContain("#abcdef");
});
