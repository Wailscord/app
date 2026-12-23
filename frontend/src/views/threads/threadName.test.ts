import { expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { threadNameFromMessage } from "./threadName";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

const message = (part: Partial<Message>) => ({ id: "1", channel_id: "2", type: 0, content: "", embeds: [], attachments: [], mentions: [], author: { id: "3", username: "ana" }, ...part }) as unknown as Message;

test("a thread takes the first line of its message, cut between words", () => {
  expect(threadNameFromMessage(message({ content: "# Release plan\nSecond line" }))).toBe("Release plan");
  expect(threadNameFromMessage(message({ content: "We should move the release to Thursday because of the holiday" }))).toBe("We should move the release to Thursday ");
  expect(threadNameFromMessage(message({ content: "x".repeat(60) }))).toBe(`${"x".repeat(40)}...`);
  expect(threadNameFromMessage(undefined)).toBe("");
});

test("an embed title wins over the text", () => {
  expect(threadNameFromMessage(message({ content: "https://example.com", embeds: [{ title: "Example" }] }))).toBe("Example");
});
