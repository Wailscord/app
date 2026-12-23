import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Message } from "@/discord/types";
import { dispatch, emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { MessageFlags, MessageType } from "@/views/chat/constants";
import { setCallChatEnabled, watchCallChat } from "./callChat";

const me = { id: "1", username: "me" };
const author = { id: "2", username: "alex" };
const channels = ["10", "11"].map((id) => ({ id, type: ChannelType.GUILD_VOICE }));
function ready(permission = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) {
  emit("READY", { user: me, users: [author], guilds: [{ id: "100", owner_id: "3", channels,
    roles: [{ id: "100", permissions: String(permission) }], members: [{ user: me, roles: [] }] }] });
}
function send(id: string, patch: Partial<Message> = {}, t = "MESSAGE_CREATE") {
  dispatch({ t, s: 1, d: { id, channel_id: "10", guild_id: "100", author, type: MessageType.DEFAULT,
    content: id, mentions: [], mention_roles: [], attachments: [], embeds: [], ...patch } });
}

const listeners: ReturnType<typeof watchCallChat>[] = [];
function listen(id = "10") {
  let visible: Message[] = [];
  const listener = watchCallChat(id, "100", (rows) => { visible = rows; });
  listeners.push(listener);
  return { ...listener, text: () => visible.map((m) => m.content) };
}

beforeEach(() => {
  vi.useFakeTimers();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { setItem: values.set.bind(values), getItem: values.get.bind(values) });
  ready();
});
afterEach(() => {
  for (const listener of listeners.splice(0)) listener.close();
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("only the last three gateway messages linger for ten seconds after the last arrival", () => {
  const room = listen();
  send("1");
  send("2");
  send("3");
  vi.advanceTimersByTime(9000);
  send("4");
  vi.advanceTimersByTime(9999);
  expect(room.text()).toEqual(["2", "3", "4"]);
  vi.advanceTimersByTime(1);
  expect(room.text()).toEqual([]);
});

test("hover holds the original messages, applies edits and deletes, and releases to the newest burst", () => {
  const room = listen();
  send("1");
  send("2");
  room.freeze(true);
  send("3");
  send("4");
  send("5");
  dispatch({ t: "MESSAGE_UPDATE", s: 2, d: { channel_id: "10", id: "1", content: "edited" } });
  dispatch({ t: "MESSAGE_DELETE_BULK", s: 3, d: { channel_id: "10", ids: ["2", "4"] } });
  expect(room.text()).toEqual(["edited"]);
  room.freeze(false);
  expect(room.text()).toEqual(["3", "5"]);
  room.freeze(true);
  vi.advanceTimersByTime(10000);
  dispatch({ t: "MESSAGE_DELETE", s: 4, d: { channel_id: "10", id: "3" } });
  expect(room.text()).toEqual(["5"]);
  room.freeze(false);
  expect(room.text()).toEqual([]);
});

test("optimistic, ephemeral, Stage lifecycle, other-room and stale gateway events stay out", () => {
  const room = listen();
  send("1", {}, "MESSAGE_CREATE_OPTIMISTIC");
  send("2", { flags: MessageFlags.EPHEMERAL });
  send("3", { flags: MessageFlags.LOADING });
  send("4", { channel_id: "11" });
  send("5", { guild_id: "200" });
  for (const type of [MessageType.STAGE_START, MessageType.STAGE_END, MessageType.STAGE_RAISE_HAND, MessageType.STAGE_TOPIC, MessageType.STAGE_SPEAKER]) {
    send(String(type), { type });
  }
  ready(Permissions.VIEW_CHANNEL);
  const denied = listen();
  send("6");
  expect(denied.text()).toEqual([]);
  ready();
  send("7");
  expect(room.text()).toEqual([]);
  expect(denied.text()).toEqual([]);
});

test("disabled channels survive READY but not logout, and stale accounts cannot change the choice", () => {
  setCallChatEnabled("1", "10", false);
  ready();
  const hidden = listen(), other = listen("11");
  setCallChatEnabled("2", "10", true);
  send("1");
  send("2", { channel_id: "11" });
  expect(hidden.text()).toEqual([]);
  expect(other.text()).toEqual(["2"]);
  emit("LOGOUT", null);
  ready();
  const fresh = listen();
  send("3");
  expect(fresh.text()).toEqual(["3"]);
  fresh.close();
  send("4");
  expect(fresh.text()).toEqual(["3"]);
});
