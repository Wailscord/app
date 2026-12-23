import { afterEach, expect, test, vi } from "vitest";
import { emit } from "./dispatcher";
import "./index";
import { getMessages } from "./message";
import { queuePreview, requestPreview } from "./requestPreviews";
import { getPrivateSidebar } from "./sidebar";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (s: string) => s }));
const user = { id: "1", username: "self", discriminator: "0", avatar: null };
const author = { ...user, id: "2", username: "sender" };
const ids = Array.from({ length: 28 }, (_, i) => String(10 + i));
const message = (channel_id: string, id = `1${channel_id}`) => ({
  id, channel_id, author, type: 0, content: "hello", flags: 0, mentions: [], mention_roles: [], attachments: [], embeds: [],
});
function delayedResponse() {
  let resolve!: (response: unknown) => void;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
const row = (id: string) => ({ channel_id: id, message_preview: message(id) });
function ready(mask = 0) {
  emit("READY", { user, guilds: [], regional_feature_config: { teen_by_default_settings: mask },
    private_channels: ids.map((id) => ({ id, type: 1, recipient_ids: [author.id], is_message_request: id !== "37",
      is_spam: id === "36", last_message_id: `1${id}`, is_message_request_timestamp: id === "10" ? "2026-01-01T00:00:00Z" : null })) });
}

afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("deduplicated request snippets load 25 at a time without populating scrollback", async () => {
  ready();
  const { requests } = getPrivateSidebar();
  expect(requests.map((c) => c.id)).toEqual(ids.slice(0, -1).reverse());
  request.mockImplementation((_method, _url, { channel_ids }: { channel_ids: string[] }) =>
    Promise.resolve({ status: 200, body: channel_ids.map(row) }));
  for (const id of ids) { queuePreview(id); queuePreview(id); }
  await vi.waitFor(() => expect(requestPreview("36")).toMatchObject({ content: "hello" }));
  expect(request.mock.calls).toEqual([ids.slice(0, 25), ids.slice(25, 27)].map((channel_ids) =>
    ["GET", "/users/@me/message-requests/supplemental-data", { channel_ids }, undefined]));
  expect(requestPreview("37")).toBeUndefined();
  expect(getMessages("10")).toEqual([]);
  emit("MESSAGE_UPDATE", { channel_id: "10", id: "110", content: "edited" });
  expect(requestPreview("10")).toMatchObject({ content: "edited" });
  emit("MESSAGE_DELETE", { channel_id: "10", id: "999" });
  expect(requestPreview("10")).toMatchObject({ content: "edited" });
  emit("MESSAGE_DELETE_BULK", { channel_id: "10", ids: ["110"] });
  expect(requestPreview("10")).toBeNull();
});

test("restricted Inbox and normal DMs never request a snippet, Spam still can", async () => {
  ready(4);
  request.mockResolvedValue({ status: 200, body: [row("36"), row("10")] });
  for (const id of ids) queuePreview(id);
  await vi.waitFor(() => expect(requestPreview("36")).toMatchObject({ content: "hello" }));
  expect(request).toHaveBeenCalledExactlyOnceWith("GET", "/users/@me/message-requests/supplemental-data", { channel_ids: ["36"] }, undefined);
  expect(requestPreview("10")).toBeUndefined();
  emit("USER_UPDATE", { id: "1", age_verification_status: 4 });
  expect(requestPreview("10")).toBeUndefined();
  queuePreview("10");
  await vi.waitFor(() => expect(requestPreview("10")).toMatchObject({ content: "hello" }));
  emit("USER_UPDATE", { id: "1", age_verification_status: 5 });
  expect(requestPreview("10")).toBeUndefined();
});

test("gateway edits, new messages, deletions and decisions win against a delayed batch", async () => {
  ready();
  const result = delayedResponse();
  request.mockReturnValue(result.promise);
  ids.slice(0, 9).forEach(queuePreview);
  await Promise.resolve();
  emit("MESSAGE_UPDATE", { id: "110", channel_id: "10", content: "new" });
  emit("MESSAGE_CREATE", { ...message("11", "900"), content: "latest" });
  emit("MESSAGE_DELETE", { id: "112", channel_id: "12" });
  emit("CHANNEL_UPDATE", { id: "13", is_message_request: false });
  emit("CHANNEL_DELETE", { id: "14" });
  emit("CHANNEL_CREATE", { id: "14", type: 1, recipient_ids: [author.id], is_message_request: true });
  result.resolve({ status: 200, body: [...ids.slice(0, 5).map(row), { channel_id: "15", message_preview: message("16") },
    { channel_id: "16", message_preview: message("16", "109") }, { channel_id: "17", message_preview: { ...message("17"), guild_id: "123" } },
    { channel_id: "18", message_preview: { ...message("18"), flags: 64 } }] });
  await vi.waitFor(() => expect(requestPreview("10")).toMatchObject({ content: "new" }));
  expect(requestPreview("11")).toMatchObject({ content: "latest" });
  expect(requestPreview("12")).toBeNull();
  expect(requestPreview("13")).toBeUndefined();
  expect(requestPreview("14")).toBeUndefined();
  for (const id of ["15", "16", "17", "18"]) expect(requestPreview(id)).toBeNull();
});

test("failed summaries do not loop and the next login can try afresh", async () => {
  ready();
  request.mockResolvedValueOnce({ status: 403, body: { message: "denied" } });
  queuePreview("10");
  await vi.waitFor(() => expect(requestPreview("10")).toBe("failed"));
  queuePreview("10");
  await Promise.resolve();
  expect(request).toHaveBeenCalledOnce();
  const result = delayedResponse();
  request.mockReturnValueOnce(result.promise).mockResolvedValueOnce({ status: 200, body: [] });
  queuePreview("11");
  await Promise.resolve();
  ready();
  result.resolve({ status: 200, body: [row("11")] });
  queuePreview("10");
  await vi.waitFor(() => expect(requestPreview("10")).toBeNull());
  expect(requestPreview("11")).toBeUndefined();
});
