import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { MainActivityResourceMenu } from "@/discord/mainActivity";
import { ChannelType, RelationshipType } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { Permissions as P } from "@/utils/permissions";
import { MessageFlags } from "@/views/chat/constants";
import { useAppMenuTarget } from "./appMenuTarget";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request }, NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url,
}));

const app = { id: "42", name: "Orbit" };
const author = { id: "2", username: "Alice" };
const message = { id: "401", channel_id: "101", guild_id: "100", author, content: "Meeting", type: 0 };
const permissions = String(P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY);
const guild = {
  id: "100", owner_id: "9", roles: [{ id: "100", permissions }], members: [{ user_id: "1", roles: [] }, { user: author, roles: [] }],
  channels: [{ id: "101", type: ChannelType.GUILD_TEXT }, { id: "102", type: ChannelType.GUILD_TEXT, nsfw: true }],
};
const ready = {
  user: { id: "1", nsfw_allowed: false }, users: [author], session_id: "local",
  guilds: [guild, { ...guild, id: "200", roles: [{ id: "200", permissions }], channels: [{ id: "201", type: ChannelType.GUILD_TEXT }] }],
  private_channels: [{ id: "301", type: ChannelType.DM, recipient_ids: ["2"] }],
  cached_messages: { "101": [message, { ...message, id: "402", flags: MessageFlags.EPHEMERAL },
    { ...message, id: "403", state: "SEND_FAILED" }, { ...message, id: "404", guild_id: "200" }],
    "201": [{ ...message, channel_id: "201", guild_id: "200" }], "301": [{ ...message, channel_id: "301", guild_id: undefined }] },
};

function Target({ menu }: { menu: MainActivityResourceMenu }) {
  const resolved = useAppMenuTarget(app, "1", "100", menu);
  return resolved?.type ?? "unavailable";
}
const review = (menu: MainActivityResourceMenu) => renderToStaticMarkup(createElement(Target, { menu }));
const channel = (id = "101") => review({ x: 0, y: 0, type: "channel", id });
const chat = (id = "401", channel_id = "101") => review({ x: 0, y: 0, type: "message", id, channel_id });
const user = () => review({ x: 0, y: 0, type: "user", id: author.id });

afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

test("an app menu can only use cached, visible server resources from the current account", () => {
  emit("READY", ready);
  expect(channel()).toBe("channel");
  expect(chat()).toBe("message");
  expect(user()).toBe("user");
  for (const id of ["102", "201", "301", "999"]) {
    expect(channel(id)).toBe("unavailable");
    expect(chat("401", id)).toBe("unavailable");
  }
  for (const id of ["402", "403", "404", "999"]) expect(chat(id)).toBe("unavailable");
  emit("READY", { ...ready, user: { id: "9" }, session_id: "other" });
  expect(channel()).toBe("unavailable");
  expect(chat()).toBe("unavailable");
  expect(user()).toBe("unavailable");
  expect(request).not.toHaveBeenCalled();
});

test("blocking the author and losing message history or channel access invalidate the corresponding menus", () => {
  emit("READY", ready);
  expect(chat()).toBe("message");
  emit("RELATIONSHIP_ADD", { id: author.id, type: RelationshipType.BLOCKED });
  expect(chat()).toBe("unavailable");
  expect(user()).toBe("unavailable");
  emit("READY", ready);
  expect(chat()).toBe("message");
  emit("MESSAGE_DELETE", message);
  expect(chat()).toBe("unavailable");
  emit("READY", ready);
  const deny = (permission: bigint) => emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(permission) }] });
  deny(P.READ_MESSAGE_HISTORY);
  expect(channel()).toBe("channel");
  expect(chat()).toBe("unavailable");
  deny(P.VIEW_CHANNEL);
  expect(channel()).toBe("unavailable");
  expect(request).not.toHaveBeenCalled();
});
