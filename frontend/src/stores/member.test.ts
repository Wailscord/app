import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "./dispatcher";
import { getMember, getMemberColor, useMemberStore } from "./member";
import { getUser } from "./user";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));

const tag = () => ({ tag: "ART", badge: "b", identity_enabled: true, identity_guild_id: "10" });
const bot = () => ({ id: "2", username: "Painter", discriminator: "0", avatar: null, bot: true, primary_guild: tag() });
const member = (nick: string | null = null) => ({ roles: ["20"], nick, joined_at: "2026-01-01T00:00:00Z", flags: 0, avatar: null });
let id = 100;

function message(author: { id: string; username: string }, nick?: string) {
  emit("MESSAGE_CREATE", { id: String(++id), type: 0, channel_id: "11", guild_id: "10", content: "", author, member: member(nick),
    mentions: [], mention_roles: [], attachments: [], embeds: [] });
}

beforeEach(() => emit("READY", { user: { id: "1", username: "me" }, users: [], private_channels: [], guilds: [{ id: "10", owner_id: "9", features: [],
  roles: [{ id: "10", permissions: "0" }, { id: "20", permissions: "0", color: 255, position: 1 }], channels: [{ id: "11", type: 0 }] }] }));
afterEach(() => emit("LOGOUT", null));

test("another message from the same author does not replace the author", () => {
  message(bot());
  const author = getUser("2"), stored = getMember("10", "2"), { v } = useMemberStore.getState();
  message(bot());
  expect(getUser("2")).toBe(author);
  expect(getMember("10", "2")).toBe(stored);
  expect(useMemberStore.getState().v).toBe(v);
  message(bot(), "Brush");
  expect(getMember("10", "2")).toMatchObject({ nick: "Brush", roles: ["20"] });
});

test("a new member does not replace the name colors of the others", () => {
  message(bot());
  const color = getMemberColor("10", "2");
  expect(color).toMatchObject({ roleId: "20", color: "#0000ff" });
  message({ id: "3", username: "Nova" });
  expect(getMemberColor("10", "2")).toBe(color);
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "20", permissions: "0", color: 65280, position: 1 } });
  expect(getMemberColor("10", "2")).toMatchObject({ color: "#00ff00" });
});
