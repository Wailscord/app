import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { greetingSticker } from "@/discord/greet";
import type { Message } from "@/discord/types";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { greetingChannel, sendGreeting } from "@/stores/actions/greet";
import { emit } from "@/stores/dispatcher";
import { getMessages } from "@/stores/message";
import { Permissions } from "@/utils/permissions";
import { MessageType } from "../../constants";

const service = vi.hoisted(() => ({ requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guildId = G.lounge.id;
const channelId = G.lounge.ch.general;
let join: Message;

beforeEach(() => {
  vi.useFakeTimers();
  const session = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(session);
  service.requestWithOptions.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(session));
  const target = session.messages.get(channelId)?.find((message) => message.type === MessageType.USER_JOIN);
  if (!target) throw new Error("Missing member join in #general");
  join = target;
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [join], kind: "initial", limit: 50 });
});

afterEach(() => {
  emit("LOGOUT", {});
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("the default wave mentions the joiner and appears only once after the gateway echo", async () => {
  const unsubscribe = on("discord:dispatch", (event) => {
    const { t, d } = event as { t: string; d: Message };
    if (t === "MESSAGE_CREATE") emit("MESSAGE_CREATE", d);
  });
  try {
    await sendGreeting({ ...join, guild_id: undefined }, ME.id);
    expect(service.requestWithOptions).toHaveBeenCalledWith("POST", `/channels/${channelId}/greet`, null, {
      sticker_ids: ["749054660769218631"],
      message_reference: { guild_id: guildId, channel_id: channelId, message_id: join.id },
    }, { context: { location: "greet" } });
    expect(getMessages(channelId)[1]).toMatchObject({
      type: MessageType.REPLY, content: "", referenced_message: { id: join.id }, mentions: [{ id: join.author.id }],
      sticker_items: [{ id: "749054660769218631", format_type: 3, name: "Wave" }],
    });
    vi.advanceTimersByTime(300);
    expect(getMessages(channelId)).toHaveLength(2);
    expect(state.mockState().messages.get(channelId)?.at(-1)?.id).toBe(getMessages(channelId)[1].id);
  } finally {
    unsubscribe();
  }
});

test("the sticker uses both snowflake timestamps, ignoring worker and sequence bits", () => {
  expect(greetingSticker({ ...join, id: "8388608" }, "4194304")).toMatchObject({ id: "781291131828699156", format_type: 2 });
  expect(greetingSticker({ ...join, id: "12582911" }, "8388607").id).toBe("781291131828699156");
  expect(greetingSticker({ ...join, id: "8388608" }, "12582912").id).toBe("819128604311027752");
});

test("only the join-reply flag suppresses waves, including on an already rendered join", async () => {
  emit("GUILD_UPDATE", { id: guildId, system_channel_flags: 1 | 32 });
  expect(greetingChannel(join, ME.id)?.id).toBe(channelId);
  expect(greetingChannel({ ...join, author: { ...join.author, bot: true } }, ME.id)).toBeNull();
  expect(greetingChannel({ ...join, type: MessageType.GUILD_BOOST }, ME.id)).toBeNull();
  emit("GUILD_UPDATE", { id: guildId, system_channel_flags: 1 | 8 | 32 });
  expect(greetingChannel(join, ME.id)).toBeNull();
  await expect(sendGreeting(join, ME.id)).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("sending rechecks the account, pending membership, visibility and send permission", async () => {
  await expect(sendGreeting(join, "previous-account")).rejects.toThrow();
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, pending: true });
  await expect(sendGreeting(join, ME.id)).rejects.toThrow();
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, pending: false });
  for (const bit of [Permissions.SEND_MESSAGES, Permissions.VIEW_CHANNEL, Permissions.READ_MESSAGE_HISTORY]) {
    emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(bit) }] });
    await expect(sendGreeting(join, ME.id)).rejects.toThrow();
  }
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("a rate limit leaves no phantom reply", async () => {
  service.requestWithOptions.mockResolvedValueOnce({ status: 429, body: { message: "Rate limited" } });
  await expect(sendGreeting(join, ME.id)).rejects.toMatchObject({ status: 429 });
  expect(getMessages(channelId)).toEqual([join]);
});

test("a role subscription greeting sends a celebratory sticker with the subscription reply reference", async () => {
  const purchase: Message = { ...join, type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, role_subscription_data: {
    role_subscription_listing_id: "77", tier_name: "Supporter", total_months_subscribed: 1, is_renewal: false,
  } };
  state.mockState().messages.set(channelId, [purchase]);
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [purchase], kind: "initial", limit: 50 });
  await sendGreeting(purchase, ME.id);
  const reply = getMessages(channelId).at(-1);
  expect(reply).toMatchObject({
    type: MessageType.REPLY, referenced_message: { id: purchase.id }, mentions: [{ id: purchase.author.id }],
    sticker_items: [{ format_type: 2 }],
  });
  expect(["781323471249604648", "781324642736144424", "781323769960202280", "781324722394103808", "813951723822645278"]).toContain(reply?.sticker_items?.[0].id);
  expect(service.requestWithOptions).toHaveBeenCalledWith("POST", `/channels/${channelId}/greet`, null, {
    sticker_ids: [reply?.sticker_items?.[0].id],
    message_reference: { guild_id: guildId, channel_id: channelId, message_id: purchase.id },
  }, { context: { location: "greet" } });
});

test("role greetings honor their own suppression flag and recheck access after rendering", async () => {
  const purchase: Message = { ...join, type: MessageType.ROLE_SUBSCRIPTION_PURCHASE, role_subscription_data: {
    role_subscription_listing_id: "77", tier_name: "Supporter", total_months_subscribed: 6, is_renewal: true,
  } };
  emit("GUILD_UPDATE", { id: guildId, system_channel_flags: 8 | 16 });
  expect(greetingChannel(purchase, ME.id)?.id).toBe(channelId);
  emit("GUILD_UPDATE", { id: guildId, system_channel_flags: 32 });
  expect(greetingChannel(purchase, ME.id)).toBeNull();
  await expect(sendGreeting(purchase, ME.id)).rejects.toThrow();
  emit("GUILD_UPDATE", { id: guildId, system_channel_flags: 0 });
  for (const bit of [Permissions.READ_MESSAGE_HISTORY, Permissions.VIEW_CHANNEL, Permissions.SEND_MESSAGES]) {
    emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(bit) }] });
    await expect(sendGreeting(purchase, ME.id)).rejects.toThrow();
  }
  emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [] });
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, pending: true });
  await expect(sendGreeting(purchase, ME.id)).rejects.toThrow();
  await expect(sendGreeting(purchase, "previous-account")).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("slowmode prevents a second wave until the cooldown expires", async () => {
  emit("CHANNEL_UPDATE", { id: channelId, rate_limit_per_user: 10 });
  await sendGreeting(join, ME.id);
  await expect(sendGreeting(join, ME.id)).rejects.toThrow();
  expect(service.requestWithOptions).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(10_000);
  await sendGreeting(join, ME.id);
  expect(getMessages(channelId)).toHaveLength(3);
});
