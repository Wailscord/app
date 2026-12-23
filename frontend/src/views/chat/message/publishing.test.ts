import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { mockState } from "@/platform/mock/state";
import { emit, getMessage } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { MessageFlags, MessageType } from "../constants";
import { publishMessage } from "./actions";
import { publishState } from "./publishing";

const transport = vi.hoisted(() => vi.fn<typeof request>());
vi.mock("@/platform/native", () => ({
  DiscordService: { request: transport },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const guild = G.lounge;
const id = guild.ch.announcements;
const state = mockState();
const channel = state.channels.get(id);
const history = state.messages.get(id);
assert(channel && history, "Missing mock announcements");
const message = { ...history[0], author: ME, flags: MessageFlags.SUPPRESS_EMBEDS };
const path = `/channels/${id}/messages/${message.id}`;
const publish = () => publishMessage(id, message.id);
const current = () => getMessage(id, message.id);

beforeEach(() => {
  transport.mockReset().mockImplementation(request);
  state.messages.set(id, [{ ...message }]);
  emit("READY", { user: ME, guilds: [{ id: guild.id, channels: [channel], roles: guild.roles, members: guild.members }] });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: id, kind: "initial", limit: 50, messages: [message] });
});

afterEach(() => {
  state.messages.set(id, history);
  state.channels.set(id, channel);
});

test("publishing preserves flags, updates the source once and persists in offline history", async () => {
  const events: unknown[] = [];
  const off = on("discord:dispatch", (event) => events.push(event));
  try {
    await publish();
    await publish();
    expect(current()).toMatchObject({ flags: 5, edited_timestamp: null });
    expect(request("GET", path, null, null).body).toMatchObject({ flags: 5 });
    expect(request("POST", `${path}/crosspost`, null, null)).toMatchObject({ status: 400, body: { code: 40033 } });
    expect(events).toMatchObject([{ t: "MESSAGE_UPDATE", d: { id: message.id, flags: 5 } }]);
    expect(transport).toHaveBeenCalledTimes(1);
  } finally { off(); }
});

test("another author's announcement needs both send and manage permissions at confirmation", async () => {
  const other = { ...message, author: U.nova };
  emit("MESSAGE_UPDATE", other);
  state.messages.set(id, [other]);
  await expect(publish()).rejects.toThrow();
  expect(request("POST", `${path}/crosspost`, null, null).status).toBe(403);
  const setPermissions = (deny: bigint) => {
    const next: Channel = { ...channel, permission_overwrites: [{ id: ME.id, type: 1, allow: String(Permissions.MANAGE_MESSAGES), deny: String(deny) }] };
    state.channels.set(id, next);
    emit("CHANNEL_UPDATE", next);
  };
  setPermissions(Permissions.SEND_MESSAGES);
  await expect(publish()).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
  setPermissions(0n);
  await publish();
  expect(current()?.flags).toBe(5);
});

test("revoked send permission, deletion and unsupported messages never start a request", async () => {
  for (const flags of [2, MessageFlags.EPHEMERAL, MessageFlags.LOADING, MessageFlags.HAS_SNAPSHOT, MessageFlags.IS_VOICE_MESSAGE]) {
    expect(publishState({ ...message, flags }, channel)).toBeNull();
  }
  expect(publishState({ ...message, type: MessageType.CHANNEL_PINNED_MESSAGE }, channel)).toBeNull();
  expect(publishState({ ...message, state: "SENDING" }, channel)).toBeNull();
  expect(publishState({ ...message, state: "SEND_FAILED" }, channel)).toBeNull();
  expect(publishState(message, { ...channel, type: ChannelType.GUILD_TEXT })).toBeNull();
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: guild.id, type: 0, allow: "0", deny: String(Permissions.SEND_MESSAGES) }] });
  await expect(publish()).rejects.toThrow();
  emit("MESSAGE_DELETE", { channel_id: id, id: message.id });
  await expect(publish()).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
});

test("publication failure leaves the message retryable and a late response keeps concurrent edits", async () => {
  transport.mockReturnValueOnce({ status: 429, body: { message: "Rate limited", retry_after: 90 } });
  await expect(publish()).rejects.toMatchObject({ status: 429 });
  expect(current()?.flags).toBe(4);
  const pending = publish();
  emit("MESSAGE_UPDATE", { channel_id: id, id: message.id, content: "Edited while publishing", flags: MessageFlags.HAS_THREAD });
  await pending;
  expect(current()).toMatchObject({ content: "Edited while publishing", flags: 33 });
});
