import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { replyTo, Writer } from "@/platform/mock/fixtures/kit";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit, useChannelStore, useGuildStore, useMemberStore, useMessageStore, useUserStore } from "@/stores";
import { MessageType } from "../../constants";
import { ThreadStarter } from "./ThreadStarter";

vi.mock("@/platform/native", () => ({ DiscordService: { request: (...args: Parameters<typeof request>) => request(...args) }, AppService: {}, NativeEvents: {}, proxied: (url: string) => url }));

const stores = [useChannelStore, useGuildStore, useMemberStore, useMessageStore, useUserStore];
const source = new Writer(G.lounge.ch.general, G.lounge).say(10, "kai", "Where should we eat?");
const starter = new Writer("99", G.lounge).say(9, "kai", "", { ...replyTo(source), type: MessageType.THREAD_STARTER_MESSAGE });
const sync = () => { for (const store of stores) Object.assign(store.getInitialState(), store.getState()); };

function render(extra: Partial<Message> = {}) {
  sync();
  return renderToStaticMarkup(<ThreadStarter message={{ ...starter, ...extra }} highlighted={false} fallback="unavailable" />);
}

beforeEach(() => { emit("READY", buildSnapshot(mockState())); });
afterEach(() => { emit("LOGOUT", null); sync(); });

test("a thread shows the message it was started from", () => {
  expect(render()).toContain("Where should we eat?");
});

test("a loaded original wins over the copy in the thread", () => {
  emit("LOAD_MESSAGES_SUCCESS", { channelId: source.channel_id, messages: [{ ...source, content: "Dinner at 8?" }], kind: "initial", limit: 50 });
  expect(render()).toContain("Dinner at 8?");
  expect(render({ referenced_message: undefined })).toContain("Dinner at 8?");
});

test("a deleted or missing original falls back to the notice", () => {
  expect(render({ referenced_message: null })).toBe("unavailable");
  expect(render({ referenced_message: undefined })).toBe("unavailable");
});
