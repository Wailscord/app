import { beforeEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";

vi.mock("@/platform/phone", async (original) => ({ ...await original<typeof import("@/platform/phone")>(), isAndroid: true }));
vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn(async () => ({ status: 200, body: {} })) },
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(async () => undefined), clearNotifications: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const { emit } = await import("./dispatcher");
await import("./index");
const n = await import("./notifications");
const { AppService } = await import("@/platform/native");

const play = vi.fn(async () => undefined);
vi.stubGlobal("Audio", class { volume = 1; play = play; });

const user = (id: string, name: string) => ({ id, username: name, discriminator: "0", global_name: name, avatar: "face" });

beforeEach(() => {
  vi.mocked(AppService.notify).mockClear();
  play.mockClear();
  n.setNotificationSettings({ desktopType: "ALL", disabledSounds: [] });
  emit("READY", {
    user: user("1", "Me"), session_id: "phone", users: [user("2", "River")], guilds: [], merged_members: [], relationships: [],
    private_channels: [{ id: "20", type: 1, recipient_ids: ["2"] }, { id: "21", type: 3, name: "Hikers", recipient_ids: ["2"] }],
    read_state: { entries: [], partial: false }, user_guild_settings: { entries: [], partial: false },
    user_settings: { status: { status: { value: "online" } } },
  });
});

let id = 1500000000000000000n;
const message = (channel: string) => ({
  id: String(++id), channel_id: channel, author: user("2", "River"), content: "hello", timestamp: "", edited_timestamp: null, tts: false,
  mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false, type: 0,
}) as unknown as Message;

test("the sender and the conversation are separate, and only Android makes the sound", () => {
  n.handleMessageCreate(message("20"));
  expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: "River", body: "hello", conversation: undefined, silent: false }));
  n.handleMessageCreate(message("21"));
  expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: "River", conversation: "\u2068Hikers\u2069", silent: false }));
  expect(play).not.toHaveBeenCalled();
});

test("a disabled message sound makes the notification silent", () => {
  n.setNotificationSettings({ disabledSounds: ["message1"] });
  n.handleMessageCreate(message("20"));
  expect(AppService.notify).toHaveBeenLastCalledWith(expect.objectContaining({ silent: true }));
});

test("without notifications the page makes the sound", () => {
  n.setNotificationSettings({ desktopType: "NEVER" });
  n.handleMessageCreate(message("20"));
  expect(AppService.notify).not.toHaveBeenCalled();
  expect(play).toHaveBeenCalledOnce();
});
