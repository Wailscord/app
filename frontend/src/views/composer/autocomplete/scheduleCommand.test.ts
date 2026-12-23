import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit, getMessages } from "@/stores";
import { createScheduledMessage } from "@/stores/actions/scheduledMessages";
import { Permissions } from "@/utils/permissions";
import { openSchedule } from "../Schedule";
import { commandArguments } from "./commands";
import { builtinCommands } from "./builtins";
import { openCommandSchedule } from "./scheduleCommand";

vi.mock("@/platform/native", () => ({
  DiscordService: {},
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));
vi.mock("../Schedule", () => ({ openSchedule: vi.fn() }));
vi.mock("@/stores/actions/scheduledMessages", () => ({ createScheduledMessage: vi.fn() }));

const dm = { id: "101", type: ChannelType.DM, recipient_ids: ["9"] };
const room = { id: "201", type: ChannelType.GUILD_TEXT, guild_id: "200" };
const timestamp = "2030-01-02T03:04:00.000Z";

function ready(premium_type = 0, permissions: bigint = Permissions.VIEW_CHANNEL) {
  const user = { id: "1", username: "me", discriminator: "0", avatar: null, premium_type };
  emit("READY", { user, private_channels: [dm], guilds: [{
    id: room.guild_id, channels: [room], roles: [{ id: room.guild_id, permissions: String(permissions) }], members: [{ user, roles: [] }],
  }] });
}

function open(channel: Channel, text = "hello") {
  const [command] = builtinCommands(channel, "sched");
  expect.assert(command);
  const args = commandArguments(command, new Map([["message", text]]), channel.guild_id);
  if ("message" in args) throw new Error(args.message);
  const input = { active: () => true, onSuccess: vi.fn(), onCancel: vi.fn() };
  openCommandSchedule(channel, args.options, input);
  const picker = vi.mocked(openSchedule).mock.calls.at(-1)?.[0];
  expect.assert(picker);
  return { ...picker, input };
}

afterEach(() => {
  emit("LOGOUT", null);
  vi.resetAllMocks();
});

test("send permission, not app command permission, controls guild scheduling even after opening the picker", async () => {
  ready(0, Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES);
  const picker = open(room);
  ready(0, Permissions.VIEW_CHANNEL | Permissions.USE_APPLICATION_COMMANDS);
  expect(builtinCommands(room, "schedule")).toEqual([]);
  await expect(picker.onSubmit(timestamp)).rejects.toThrow();
  expect(createScheduledMessage).not.toHaveBeenCalled();
  expect(picker.input.onSuccess).not.toHaveBeenCalled();
});

test.each([[0, 2000], [1, 2000], [2, 4000]])("validates the required message and exact tier %i limit", (tier, limit) => {
  ready(tier);
  const [command] = builtinCommands(dm, "schedule");
  expect.assert(command);
  for (const text of ["  ", "x".repeat(limit + 1)]) {
    expect(commandArguments(command, new Map([["message", text]]))).toMatchObject({ name: "message", message: expect.any(String) });
  }
  expect(commandArguments(command, new Map([["message", "x".repeat(limit)]]))).toHaveProperty("options");
});

test("cancelling retains the input, and only a successful retry closes it without an optimistic message", async () => {
  ready();
  const cancelled = open(dm);
  cancelled.onCancel?.();
  expect(cancelled.input.onCancel).toHaveBeenCalledOnce();
  expect(cancelled.input.onSuccess).not.toHaveBeenCalled();
  const picker = open(dm, "  :smile: `:smile:`  ");
  expect(createScheduledMessage).not.toHaveBeenCalled();
  vi.mocked(createScheduledMessage).mockRejectedValueOnce(new Error("offline"));
  await expect(picker.onSubmit(timestamp)).rejects.toThrow("offline");
  expect(picker.input.onSuccess).not.toHaveBeenCalled();
  await picker.onSubmit(timestamp);
  expect(createScheduledMessage).toHaveBeenLastCalledWith(dm.id, timestamp, { content: "\u{1F604} `:smile:`" });
  expect(picker.input.onSuccess).toHaveBeenCalledExactlyOnceWith(timestamp);
  expect(getMessages(dm.id)).toEqual([]);
});

test("logout invalidates both an open picker and an in-flight completion even on re-login to the same account", async () => {
  ready();
  const stale = open(dm);
  emit("LOGOUT", null);
  ready();
  await stale.onSubmit(timestamp);
  expect(createScheduledMessage).not.toHaveBeenCalled();
  const pending = open(dm);
  const request = pending.onSubmit(timestamp);
  emit("LOGOUT", null);
  ready();
  await request;
  expect(pending.input.onSuccess).not.toHaveBeenCalled();
  expect(createScheduledMessage).toHaveBeenCalledOnce();
});
