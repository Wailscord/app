import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { emit, useUserStore } from "@/stores";
import { idFromTimestamp } from "@/utils/snowflake";
import { MessageFlags } from "../constants";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (s: string) => s }));
const sent = Date.UTC(2026, 9, 25, 16, 5);
const author = { id: "1", username: "nova", global_name: "Nova", avatar: null, discriminator: "0" };
const message: Message = { id: idFromTimestamp(sent), type: 0, author, channel_id: "8", guild_id: "10", content: "<@&11>",
  timestamp: new Date(sent).toISOString(), flags: MessageFlags.FAILED_TO_MENTION_SOME_ROLES_IN_THREAD,
  tts: false, pinned: false, edited_timestamp: null, embeds: [], attachments: [], mention_everyone: false, mention_roles: ["11"], mentions: [] };
const notice = "Some roles were not mentioned or added to the thread.";
function render(props: Partial<MessageAccessoriesProps> = {}) {
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  return renderToStaticMarkup(<MessageAccessories channel={{ id: "8", type: 11, guild_id: "10" }} message={message}
    spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />);
}
afterEach(() => { vi.useRealTimers(); emit("LOGOUT", null); });

test("mention failure expires at 15 minutes from the original snowflake, even after an edit", () => {
  vi.useFakeTimers({ now: sent + 15 * 60_000 - 1 });
  emit("READY", { user: author, guilds: [] });
  const edited = { ...message, edited_timestamp: new Date().toISOString(), timestamp: new Date().toISOString() };
  expect(render({ message: edited, isEditing: true })).toContain(notice);
  vi.advanceTimersByTime(1);
  expect(render({ message: edited })).not.toContain(notice);
});

test("only the original sender sees the failure and only while Discord reports it", () => {
  vi.useFakeTimers({ now: sent + 1_000 });
  emit("READY", { user: author, guilds: [] });
  expect(render()).toContain(notice);
  expect(render({ preview: true })).not.toContain(notice);
  expect(render({ forwarded: message })).not.toContain(notice);
  expect(render({ message: { ...message, flags: 0 } })).not.toContain(notice);
  expect(render({ message: { ...message, id: "invalid" } })).not.toContain(notice);
  emit("READY", { user: { ...author, id: "2" }, guilds: [] });
  expect(render()).not.toContain(notice);
});
