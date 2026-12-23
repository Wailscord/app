import { afterEach, assert, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { createPoll, createThread } from "@/stores/actions/creation";
import { getChannel } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { getMessages } from "@/stores/message";

vi.mock("@/platform/native", () => ({
  DiscordService: {
    request: (...args: Parameters<typeof request>) => request(...args),
    requestWithOptions: (...args: Parameters<typeof request>) => request(...args),
  },
  proxied: (url: string) => url,
}));

afterEach(() => { vi.useRealTimers(); });

test("blank answer rows do not shift the posted poll's emoji, vote IDs or duration", async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 15, 14) });
  const channelId = G.lounge.ch.general;
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [], kind: "initial", limit: 50 });
  await createPoll(channelId, {
    question: "  When?  ",
    answers: [{ text: "Today" }, { text: "   " }, { text: " Tomorrow ", emoji: { id: "123", name: "custom" } }],
    allowMultiSelect: true,
    duration: 72,
  });
  const poll = getMessages(channelId).at(-1)?.poll;
  expect(poll).toMatchObject({
    question: { text: "When?" },
    answers: [
      { answer_id: 1, poll_media: { text: "Today" } },
      { answer_id: 2, poll_media: { text: "Tomorrow", emoji: { id: "123" } } },
    ],
    allow_multiselect: true,
  });
  expect(Date.parse(poll?.expiry ?? "")).toBe(Date.UTC(2026, 11, 18, 14));
});

test("a private thread keeps the parent's archive period and opens without a blank starter", async () => {
  const parent = { id: G.lounge.ch.general, type: 0, default_auto_archive_duration: 60 } as const;
  const created = await createThread(parent, "  Release notes  ", { isPrivate: true });
  expect(getChannel(created.id)).toMatchObject({
    parent_id: parent.id,
    type: 12,
    name: "Release notes",
    thread_metadata: { auto_archive_duration: 60 },
  });
  expect(request("GET", `/channels/${created.id}/messages`, null, null).body).toEqual([]);
});

test("a message thread attaches to the original message and inherits the channel archive period", async () => {
  const parent = { id: G.lounge.ch.general, type: 0, default_auto_archive_duration: 60 } as const;
  const messages = request("GET", `/channels/${parent.id}/messages`, null, null).body as { id: string; thread?: unknown }[];
  const original = messages.find((message) => message.thread == null);
  assert.isDefined(original);
  const created = await createThread(parent, "  Follow up  ", { messageId: original.id });
  expect(getChannel(created.id)).toMatchObject({
    id: original.id,
    parent_id: parent.id,
    type: 11,
    name: "Follow up",
    thread_metadata: { auto_archive_duration: 60 },
  });
});
