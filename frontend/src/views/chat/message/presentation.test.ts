import { afterEach, describe, expect, it } from "vitest";
import type { Channel, Message, User } from "@/discord/types";
import { ChannelType } from "@/discord/types";
import { setHourCycle } from "@/i18n/clock";
import { isDeletableMessage, isEditableMessage, MessageFlags, messageText, snapshotMessage } from "../constants";
import { callHistory, highlightsMention, messageTag, timestampPresentation } from "./presentation";

afterEach(() => setHourCycle("AUTO"));

const user: User = { id: "1", username: "author", global_name: null, discriminator: "0", avatar: null };
const channel: Channel = { id: "2", type: ChannelType.GUILD_TEXT, guild_id: "3" };
function message(patch: Partial<Message> = {}): Message {
  return { id: "4", channel_id: channel.id, author: user, content: "hello", timestamp: "2026-12-15T12:00:00Z", edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false, type: 0, ...patch };
}

it("copies card Markdown in display order without action metadata and conceals spoilers in summaries", () => {
  const card = message({ content: "", flags: MessageFlags.IS_COMPONENTS_V2, components: [
    { type: 17, components: [
      { type: 9, components: [{ type: 10, content: "**Title**" }], accessory: { type: 2, label: "Button", custom_id: "private" } },
      { type: 17, spoiler: true, components: [{ type: 10, content: "Answer" }] },
      { type: 24, items: [
        { label: "Details", components: [{ type: 10, content: "First" }, { type: 10, content: "Second" }] },
        { label: "Solution", spoiler: true, components: [{ type: 10, content: "Third" }] },
      ] },
    ] },
    { type: 1, components: [{ type: 2, label: "Details", custom_id: "info" }] },
  ] });
  expect(messageText(card, "copy")).toBe("**Title**\nAnswer\nFirst\nSecond\nThird");
  expect(messageText(card, "summary")).toBe("**Title**\nFirst\nSecond");
  const forward = message({ message_reference: { type: 1 }, message_snapshots: [{ message: card }] });
  expect(messageText(forward, "copy")).toBe("**Title**\nAnswer\nFirst\nSecond\nThird");
  expect(messageText(snapshotMessage(forward, card), "summary")).toBe("**Title**\nFirst\nSecond");
  expect(messageText({ ...card, flags: 0, content: "Plain" }, "copy")).toBe("Plain");
});

it("excludes voice messages, forwards and ephemeral replies from editing independently", () => {
  for (const flags of [MessageFlags.IS_VOICE_MESSAGE, MessageFlags.HAS_SNAPSHOT, MessageFlags.EPHEMERAL]) {
    expect(isEditableMessage(message({ flags }))).toBe(false);
    expect(isEditableMessage(message({ type: 19, flags: flags | MessageFlags.SUPPRESS_EMBEDS }))).toBe(false);
  }
  expect(isEditableMessage(message({ type: 19, flags: MessageFlags.SUPPRESS_EMBEDS }))).toBe(true);
});

it("allows deleting a failed local send, but not an in-flight message or another user's failed send", () => {
  const failed = { ...message(), state: "SEND_FAILED" };
  expect(isDeletableMessage(failed, true, false)).toBe(true);
  expect(isDeletableMessage(failed, false, true)).toBe(false);
  expect(isDeletableMessage({ ...message(), state: "SENDING" }, true, true)).toBe(false);
  expect(isDeletableMessage(message(), false, false)).toBe(false);
  expect(isDeletableMessage(message(), false, true)).toBe(true);
  expect(isDeletableMessage(message({ type: 3 }), true, true)).toBe(false);
  expect(isDeletableMessage(message({ flags: MessageFlags.EPHEMERAL }), true, true)).toBe(false);
});

describe("message header tags", () => {
  it("leaves ordinary people untagged", () => { expect(messageTag(message(), channel)).toBeNull(); });
  it("uses an app label and a verified check only for verified bots", () => {
    expect(messageTag(message({ author: { ...user, bot: true } }), channel)).toEqual({ type: "APP", verified: false });
    expect(messageTag(message({ author: { ...user, bot: true, public_flags: 65536 } }), channel)).toEqual({ type: "APP", verified: true });
  });
  it("gives system senders an official tag before their bot tag", () => { expect(messageTag(message({ author: { ...user, system: true, bot: true } }), channel)).toEqual({ type: "OFFICIAL", verified: true }); });
  it("distinguishes followed servers from official Discord announcements", () => {
    expect(messageTag(message({ flags: 2, message_reference: { guild_id: "7" } }), channel)).toEqual({ type: "SERVER", verified: false });
    expect(messageTag(message({ flags: 2, message_reference: { guild_id: "667560445975986187" } }), channel)).toEqual({ type: "OFFICIAL", verified: true });
    expect(messageTag(message({ flags: 2, message_reference: { type: 1 } }), channel)).toBeNull();
  });
  it("tags only a forum post's owner and lets app labels take precedence", () => {
    const post = { ...channel, type: ChannelType.PUBLIC_THREAD, owner_id: user.id };
    expect(messageTag(message(), post, true)).toEqual({ type: "OP", verified: false });
    expect(messageTag(message(), post, false)).toBeNull();
    expect(messageTag(message({ author: { ...user, bot: true } }), post, true)?.type).toBe("APP");
  });
});

describe("message timestamps", () => {
  const now = new Date(2026, 11, 15, 16, 0).getTime();
  it("uses a time today, yesterday label, then a short date in cozy headers", () => {
    setHourCycle("H12");
    expect(timestampPresentation(new Date(2026, 11, 15, 15, 45).toISOString(), false, false, now).text).toBe("3:45 PM");
    expect(timestampPresentation(new Date(2026, 11, 14, 15, 45).toISOString(), false, false, now).text).toBe("Yesterday at 3:45 PM");
    expect(timestampPresentation(new Date(2026, 11, 13, 15, 45).toISOString(), false, false, now).text).toBe("12/13/2026 3:45 PM");
    setHourCycle("AUTO");
  });
  it("uses a narrow time gutter in compact mode and for grouped-row hover times", () => {
    const date = new Date(2026, 11, 13, 15, 45).toISOString();
    setHourCycle("H12");
    expect(timestampPresentation(date, true, false, now)).toEqual({ text: "3:45 PM", widthClass: "latin24CompactTimeStamp" });
    expect(timestampPresentation(date, false, true, now).text).toBe("3:45 PM");
    setHourCycle("H23");
    expect(timestampPresentation(date, true)).toEqual({ text: "15:45", widthClass: "latin12CompactTimeStamp" });
    setHourCycle("AUTO");
  });
});

describe("private call history", () => {
  const row = message({ type: 3, call: { participants: ["1"], ended_timestamp: null } });
  const call = { channel_id: "2", message_id: "4", incoming: true };

  it("only offers to join the active call, including when connected to a different DM", () => {
    expect(callHistory(row, call, "5", "6")).toEqual({ missed: false, joinable: true, duration: null });
    expect(callHistory(row, call, "5", "2").joinable).toBe(false);
    expect(callHistory(row, { ...call, message_id: "8" }, "5")).toMatchObject({ missed: true, joinable: false });
    expect(callHistory(row, { ...call, channel_id: "9" }, "5").joinable).toBe(false);
    expect(callHistory(row, { ...call, unavailable: true }, "5")).toMatchObject({ missed: true, joinable: false });
  });

  it("distinguishes missed and attended calls even before the end timestamp arrives", () => {
    expect(callHistory(row, undefined, "1").missed).toBe(false);
    expect(callHistory(row, undefined, "5").missed).toBe(true);
    expect(callHistory(message({ type: 3 }), undefined, "5").missed).toBe(false);
  });

  it("formats elapsed time without a relative suffix and never rejoins an ended call", () => {
    const ended = (end: string) => message({ type: 3, call: { participants: ["1"], ended_timestamp: end } });
    expect(callHistory(ended(row.timestamp), call, "5")).toEqual({ missed: true, joinable: false, duration: "a few seconds" });
    expect(callHistory(ended("2026-12-15T12:40:00Z"), undefined, "1")).toEqual({ missed: false, joinable: false, duration: "40 minutes" });
    expect(callHistory(ended("invalid"), undefined, "1").duration).toBeNull();
  });
});

describe("mention background", () => {
  it("highlights direct mentions, everyone and the viewer's roles", () => {
    expect(highlightsMention(message({ mentions: [{ ...user, id: "9" }] }), "9")).toBe(true);
    expect(highlightsMention(message({ mention_everyone: true }), "9")).toBe(true);
    expect(highlightsMention(message({ mention_roles: ["6"] }), "9", { roles: ["5", "6"] })).toBe(true);
  });
  it("does not highlight a DM merely because it is unread or mentions another role", () => {
    expect(highlightsMention(message(), "9")).toBe(false);
    expect(highlightsMention(message({ mention_roles: ["7"] }), "9", { roles: ["6"] })).toBe(false);
    expect(highlightsMention(message({ mentions: [user] }), "9")).toBe(false);
    expect(highlightsMention(message({ mention_everyone: true }), null)).toBe(false);
  });
});
