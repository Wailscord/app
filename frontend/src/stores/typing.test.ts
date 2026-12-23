import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { canStyleTyping, readTypingStyle, typingStyleBody } from "@/discord/typingStyle";
import { Permissions } from "@/utils/permissions";
import { emit } from "./dispatcher";
import { useEmojiPacks } from "./emojiPacks";
import { isTyping, TYPING_TIMEOUT_MS, useTypingStore } from "./typing";
import { typingArtAllowed, usableTypingEmoji } from "./typingEmoji";
import { getCurrentUser } from "./user";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (s: string) => s }));

const joined = "2026-01-01T00:00:00Z";
const member = (user_id: string) => ({ user_id, roles: [], joined_at: joined });
const sender = "20";
const glyph = { unicode_emoji: "\u{1F431}" };
const external = { custom_emoji_id: "402", animated: true };
const local = { custom_emoji_id: "401" };
const style = { emojis: [glyph, local, external], typing_suggestion: 12, animation: 3 };
const typing = (channel_id: string, typing_indicator_style?: unknown) =>
  emit("TYPING_START", { channel_id, user_id: sender, typing_indicator_style });
const config = () => useTypingStore.getState().styles.get(sender);

beforeEach(() => {
  vi.useFakeTimers();
  emit("READY", { user: { id: "10", username: "local", premium_type: 2 }, users: [{ id: sender, username: "sender" }],
    session_id: "typing", private_channels: [{ id: "501", type: 1, recipient_ids: [sender] }],
    guilds: [{ id: "200", owner_id: "10", joined_at: joined, members: [member("10"), member(sender)],
      roles: [{ id: "200", permissions: Permissions.VIEW_CHANNEL.toString() }, { id: "201", permissions: Permissions.USE_EXTERNAL_EMOJIS.toString() }],
      emojis: [{ id: "401", name: "cat", roles: ["201"], available: true }],
      channels: [{ id: "300", type: 0, guild_id: "200" }],
      threads: [{ id: "301", type: 11, guild_id: "200", parent_id: "300" }] }],
  });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); });

test("refreshes replace the sender style across channels; stopping just one channel retains it", () => {
  typing("300", style);
  vi.advanceTimersByTime(6000);
  typing("501", { typing_suggestion: 3 });
  expect(config()?.typing_suggestion).toBe(3);
  vi.advanceTimersByTime(TYPING_TIMEOUT_MS - 6000);
  expect(isTyping("300", sender)).toBe(false);
  expect(isTyping("501", sender)).toBe(true);
  expect(config()?.typing_suggestion).toBe(3);
  typing("300", style);
  expect(config()?.emojis[2]).toEqual(external);
  emit("TYPING_STOP", { channel_id: "501", user_id: sender });
  expect(config()?.typing_suggestion).toBe(12);
  emit("MESSAGE_CREATE", { id: "1111", channel_id: "300", author: { id: sender, username: "sender" },
    type: 0, content: "sent", mentions: [], mention_roles: [], attachments: [], embeds: [], timestamp: joined });
  expect(config()).toBeUndefined();
});

test("missing styles restore the dots; replacing a session cancels the old expiry", () => {
  typing("300", style);
  typing("300");
  expect(config()).toBeUndefined();
  typing("300", style);
  vi.advanceTimersByTime(6000);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
  expect(config()).toBeUndefined();
  expect(isTyping("300", sender)).toBe(false);
  typing("300", { typing_suggestion: 1 });
  vi.advanceTimersByTime(TYPING_TIMEOUT_MS - 6000);
  expect(config()?.typing_suggestion).toBe(1);
  vi.advanceTimersByTime(6000);
  expect(config()).toBeUndefined();
});

test("direct and local emoji survive; external art follows the sender on a thread's parent, not the viewer", () => {
  expect(typingArtAllowed("501", sender, style)).toBe(true);
  expect(typingArtAllowed("300", sender, { ...style, emojis: [glyph, local, glyph] })).toBe(true);
  expect(typingArtAllowed("300", sender, style)).toBe(false);
  expect(typingArtAllowed("301", sender, style)).toBe(false);
  expect(usableTypingEmoji(local.custom_emoji_id)).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: "200", user_id: sender, roles: ["201"] });
  expect(typingArtAllowed("301", sender, style)).toBe(true);
  emit("CHANNEL_UPDATE", { id: "300", permission_overwrites: [{ id: sender, type: 1, allow: "0", deny: String(Permissions.USE_EXTERNAL_EMOJIS) }] });
  expect(typingArtAllowed("301", sender, style)).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: "200", user_id: "10", roles: ["201"] });
  expect(usableTypingEmoji(local.custom_emoji_id)).toBe(true);
  emit("GUILD_EMOJIS_UPDATE", { guild_id: "200", emojis: [{ id: "401", name: "cat", available: false }] });
  expect(usableTypingEmoji(local.custom_emoji_id)).toBe(false);
});

test("the default emoji pack exception ends with its account", () => {
  const pack = { id: "1000", name: "Cats", available: true, emojis: [{ id: "402", name: "happy", available: true }] };
  useEmojiPacks.setState({ packs: [pack], byEmoji: new Map([["402", pack]]) });
  expect(typingArtAllowed("300", sender, style)).toBe(true);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
  expect(typingArtAllowed("300", sender, style)).toBe(false);
});

test("untrusted text, non-IDs and incomplete trios never enter URLs or writes", () => {
  expect(typingStyleBody(style)?.emojis[2]).toEqual({ custom_emoji_id: "402" });
  for (const invalid of [{ unicode_emoji: "hello" }, { unicode_emoji: glyph.unicode_emoji.repeat(2) },
    { custom_emoji_id: "../401" }, { custom_emoji_id: "18446744073709551616" }, { ...glyph, ...local }]) {
    const value = { ...style, emojis: [glyph, invalid, glyph] };
    expect(readTypingStyle(value)).toEqual({ emojis: [], typing_suggestion: 12, animation: 0 });
    expect(() => typingStyleBody(value)).toThrow();
  }
  expect(readTypingStyle({ typing_suggestion: 13, emojis: [glyph] })).toBeNull();
  expect(() => typingStyleBody({ ...style, animation: 4 })).toThrow();
});

test("explicit typing perk overrides tier without truncating, rounding or accepting other grants", () => {
  const user = getCurrentUser();
  expect(canStyleTyping(user)).toBe(true);
  if (!user) throw new Error("Missing test account");
  const grant = (word: string | number) => canStyleTyping({ ...user, perks: { active_perks_bitmask: [word] } });
  expect(grant(String((1n << 63n) | (1n << 34n)))).toBe(true);
  expect(grant(String(1n << 18n))).toBe(false);
  expect(grant("18446744073709551616")).toBe(false);
  expect(grant(Number.MAX_SAFE_INTEGER + 2 ** 34)).toBe(false);
});
