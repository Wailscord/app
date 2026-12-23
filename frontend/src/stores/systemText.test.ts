import { afterEach, assert, beforeEach, expect, test } from "vitest";
import { ChannelType, type Message } from "@/discord/types";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getChannel } from "@/stores";
import { canFlagMessage } from "./actions/modReports";
import { systemText } from "./systemText";

function ready(moderator_reporting?: object) {
  emit("READY", { user: ME, guilds: [{ id: "5", name: "Lounge", owner_id: U.nova.id, moderator_reporting, roles: [{ id: "5", permissions: "66560" }],
    members: [{ user: ME, roles: [] }], channels: [{ id: "50", type: ChannelType.GUILD_TEXT, name: "news" }] }] });
}
beforeEach(() => ready());
afterEach(() => { emit("LOGOUT", null); });

function text(message: Partial<Message>) {
  const channel = getChannel("50");
  assert(channel);
  return systemText({ id: "90", channel_id: "50", author: U.nova, mentions: [], embeds: [], content: "", ...message } as Message, channel);
}

test("a system message reads as a sentence, and leaving differs from being removed", () => {
  const left = text({ type: 2, mentions: [U.nova] }), removed = text({ type: 2, mentions: [U.dax] });
  expect(left).toBeTruthy();
  expect(removed).toBeTruthy();
  expect(left).not.toBe(removed);
  expect(text({ type: 0, content: "hello" })).toBeUndefined();
});

test("an AutoMod notice names its server and its kind", () => {
  const notice = (value: string) => text({ type: 24, embeds: [{ type: "auto_moderation_notification", fields: [{ name: "notification_type", value }] }] });
  expect(notice("activity_alerts_enabled")).toContain("Lounge");
  expect(notice("activity_alerts_enabled")).not.toBe(notice("interaction_blocked"));
});

test("only other people's messages in a server that takes reports can be flagged", () => {
  const post = (author = U.nova) => ({ author, channel_id: "50" });
  expect(canFlagMessage(post())).toBe(false);
  ready({ moderator_reporting_enabled: true, moderator_report_channel_id: "50" });
  expect(canFlagMessage(post())).toBe(true);
  expect(canFlagMessage(post(ME))).toBe(false);
  ready({ moderator_reporting_enabled: false, moderator_report_channel_id: "50" });
  expect(canFlagMessage(post())).toBe(false);
});
