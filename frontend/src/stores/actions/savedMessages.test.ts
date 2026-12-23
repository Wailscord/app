import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import { emit } from "../dispatcher";
import { savedSession } from "../savedMessages";
import { fetchBookmarks, fetchSavedMessages, saveMessage, unsaveMessage } from "./savedMessages";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const channel = G.lounge.ch.general;
const due = new Date("2035-09-10T09:00:00.000Z");
let ids: string[];

beforeEach(() => {
  const mock = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(mock);
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2035-09-10T08:30:00Z"));
  const messages = mock.messages.get(channel);
  assert(messages);
  ids = messages.map((m) => m.id);
  service.request.mockReset().mockImplementation(request);
  emit("READY", { user: ME, guilds: [] });
});
afterEach(() => {
  emit("LOGOUT", {});
  vi.restoreAllMocks();
});

test("a reminder replaces a bookmark, can be rescheduled, and stays removed after reconnect", async () => {
  const id = ids[0];
  await saveMessage(channel, id, "context_menu");
  expect(savedSession().bookmarkIds.has(id)).toBe(true);
  await saveMessage(channel, id, "context_menu", due);
  expect(savedSession().bookmarkIds.has(id)).toBe(false);
  expect(savedSession().records.get(id)?.save_data.due_at).toBe(due.toISOString());
  const later = new Date("2035-09-11T09:00:00.000Z");
  await saveMessage(channel, id, "for_later_list", later);
  emit("READY", { user: ME, guilds: [] });
  await fetchSavedMessages();
  expect(savedSession().records.get(id)?.save_data.due_at).toBe(later.toISOString());
  await unsaveMessage(channel, id);
  emit("READY", { user: ME, guilds: [] });
  await fetchSavedMessages();
  expect(savedSession().records.size).toBe(0);
  expect(savedSession().bookmarkIds.size).toBe(0);
});

test("pages use the last save time and do not resurrect concurrent removals or deleted originals", async () => {
  for (const id of ids.slice(0, 27)) await saveMessage(channel, id, "context_menu");
  emit("READY", { user: ME, guilds: [] });
  await fetchSavedMessages();
  expect(savedSession().bookmarkIds.size).toBe(27);
  const first = fetchBookmarks();
  emit("SAVED_MESSAGE_DELETE", { channel_id: channel, message_id: ids[26] });
  emit("MESSAGE_DELETE_BULK", { channel_id: channel, ids: [ids[25], ids[0]] });
  await first;
  expect(savedSession().records.has(ids[26])).toBe(false);
  expect(savedSession().records.get(ids[25])?.message).toBeNull();
  expect(savedSession().records.has(ids[1])).toBe(false);
  expect(savedSession().hasMore).toBe(true);
  await fetchBookmarks();
  expect(savedSession().hasMore).toBe(false);
  expect(savedSession().records.get(ids[0])?.message).toBeNull();
  expect(savedSession().records.get(ids[1])?.message?.id).toBe(ids[1]);
  expect(savedSession().records.size).toBe(26);
});

test("live edits update previews and a deleted reminder remains removable without its message", async () => {
  const id = ids[0];
  await saveMessage(channel, id, "context_menu", due);
  emit("MESSAGE_UPDATE", { channel_id: channel, id, content: "Edited" });
  expect(savedSession().records.get(id)?.message?.content).toBe("Edited");
  emit("MESSAGE_DELETE", { channel_id: channel, id });
  expect(savedSession().records.get(id)?.message).toBeNull();
  await unsaveMessage(channel, id);
  expect(savedSession().records.has(id)).toBe(false);
});

test("a discarded account's requests cannot change another account's saves", async () => {
  await saveMessage(channel, ids[0], "context_menu", due);
  const load = fetchSavedMessages();
  const pending = saveMessage(channel, ids[1], "context_menu");
  emit("LOGOUT", {});
  emit("READY", { user: U.kai, guilds: [] });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await load;
  await fetchSavedMessages();
  expect(savedSession().records.size).toBe(0);
  expect(savedSession().bookmarkIds.size).toBe(0);
  emit("READY", { user: ME, guilds: [] });
  await fetchSavedMessages();
  expect(savedSession().records.get(ids[0])?.message?.id).toBe(ids[0]);
});

test("refused writes keep the previous save and failed pages can be retried", async () => {
  const id = ids[0];
  await saveMessage(channel, id, "context_menu");
  emit("READY", { user: ME, guilds: [] });
  await fetchSavedMessages();
  const refused = { status: 403, body: { message: "Denied" } };
  service.request.mockResolvedValueOnce(refused);
  await fetchBookmarks();
  expect(savedSession().bookmarks).toBe("failed");
  await fetchBookmarks();
  expect(savedSession().records.get(id)?.message?.id).toBe(id);
  service.request.mockResolvedValueOnce(refused);
  await expect(saveMessage(channel, id, "context_menu", due)).rejects.toThrow("Denied");
  expect(savedSession().bookmarkIds.has(id)).toBe(true);
  service.request.mockResolvedValueOnce(refused);
  await expect(unsaveMessage(channel, id)).rejects.toThrow("Denied");
  expect(savedSession().records.get(id)?.message?.id).toBe(id);
  await unsaveMessage(channel, id);
  expect(savedSession().bookmarkIds.has(id)).toBe(false);
});
