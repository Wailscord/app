import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { Permissions as P } from "@/utils/permissions";
import { canForwardTo } from "@/views/chat/message/forwarding";
import { submitDraft } from "@/views/composer/submit";
import { threadCreationRights } from "@/views/threads/browser";
import { createForumPost } from "./actions/channels";
import { interactionAccess } from "./actions/chat";
import { createPoll, createThread } from "./actions/creation";
import { sendMessage } from "./actions/messages";
import { startTyping } from "./actions/misc";
import { reactionAccess } from "./actions/reactions";
import { createScheduledMessage } from "./actions/scheduledMessages";
import { canReadHistory } from "./channelAccess";
import { useGuildStore } from "./guild";
import { canSendMessages, guildVerification } from "./guildVerification";
import { emit, getChannel, getDraft, setDraft } from "./index";
import { can } from "./permission";

const service = vi.hoisted(() => ({ sendMessage: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const now = Date.parse("2026-03-03T08:00:00Z"), guild = "100", required = "101", regular = "102", managed = "103";
const id = String(BigInt(now - 1420070400000) << 22n);
const joined = "2025-01-03T12:00:00Z";
const permissions = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY | P.SEND_MESSAGES | P.ADD_REACTIONS | P.CREATE_PUBLIC_THREADS | P.SEND_POLLS;
const current = () => guildVerification(guild);
function update(fields: Record<string, unknown>) {
  emit("GUILD_UPDATE", { id: guild, ...fields });
}
function member(roles: string[], extra = {}) {
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: id, roles, ...extra });
}
function user(fields: Record<string, unknown>) {
  emit("USER_UPDATE", { id, ...fields });
}
function ready() {
  emit("READY", { user: { id, username: "me", email: "me@example.invalid", verified: true, phone: null },
    session_id: "verification", auth_session_id_hash: "account", guilds: [{ id: guild, owner_id: "2", name: "Server", joined_at: joined, features: [],
      verification_level: 0, roles: [{ id: guild, name: "@everyone", permissions: String(permissions), managed: false, position: 0 },
        { id: required, name: "Linked", managed: true, tags: { guild_connections: null }, permissions: "0", position: 1 },
        { id: regular, name: "Regular", managed: false, permissions: "0", position: 2 },
        { id: managed, name: "Booster", managed: true, permissions: "0", position: 3 }],
      channels: [{ id: "10", type: ChannelType.GUILD_TEXT }, { id: "11", type: ChannelType.GUILD_FORUM }],
      members: [{ user_id: id, roles: [], joined_at: joined }],
    }] });
}

beforeEach(() => {
  vi.useFakeTimers({ now });
  vi.clearAllMocks();
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
});

test("a missing role gates participation, not permissions, history, drafts or other guilds", async () => {
  const channel = getChannel("10"), forum = getChannel("11");
  assert(channel && forum);
  const message = new Writer(channel.id, null).say(5, "ada", "hi", { guild_id: guild });
  setDraft("10", "unsent");
  startTyping("10");
  update({ verification_role_id: required });
  vi.advanceTimersByTime(1600);
  expect(current()).toMatchObject({ kind: "role", role: { id: required, name: "Linked" } });
  expect(guildVerification(undefined)).toBeUndefined();
  expect(guildVerification("999")).toBeUndefined();
  expect(canReadHistory(channel)).toBe(true);
  expect(can(P.SEND_MESSAGES, channel)).toBe(true);
  expect(canSendMessages(channel)).toBe(false);
  expect(canForwardTo(channel)).toBe(false);
  expect(threadCreationRights(channel)).toBeUndefined();
  expect(interactionAccess(message)).toBe("read");
  expect(reactionAccess(message)).toBe("read");
  await expect(submitDraft(channel)).resolves.toBe(false);
  await expect(sendMessage("10", "unsent")).rejects.toMatchObject({ status: 403 });
  await expect(createThread(channel, "Title", { isPrivate: false })).rejects.toThrow(/verification/i);
  await expect(createPoll("10", { question: "Go?", answers: [{ text: "yes" }], allowMultiSelect: false, duration: 1 })).rejects.toThrow(/verification/i);
  await expect(createForumPost(forum, { name: "Test", content: "body", appliedTags: [] })).rejects.toThrow();
  await expect(createScheduledMessage("10", new Date(now + 3_600_000).toISOString(), { content: "test" })).rejects.toThrow();
  expect(getDraft("10")).toBe("unsent");
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  member([required]);
  expect(canSendMessages(channel)).toBe(true);
  expect(threadCreationRights(channel)).toBe("public");
  expect(reactionAccess(message)).toBe("create");
  member([]);
  emit("GUILD_ROLE_DELETE", { guild_id: guild, role_id: required });
  expect(current()).toEqual({ kind: "role", role: undefined });
  update({ verification_role_id: null });
  expect(canSendMessages(channel)).toBe(true);
});

test("chat shows claim first, then the required role; voice shows phone/email before the role", () => {
  update({ verification_role_id: required, verification_level: 4 });
  user({ email: null, verified: false });
  expect(current()?.kind).toBe("claim");
  user({ email: "me@example.invalid" });
  expect(current()?.kind).toBe("role");
  expect(guildVerification(guild, "voice")?.kind).toBe("phone");
  update({ verification_level: 1 });
  expect(guildVerification(guild, "voice")?.kind).toBe("email");
  member([required, regular]);
  expect(current()?.kind).toBe("email");
  user({ phone: "+12025550144" });
  expect(current()).toBeUndefined();
  member([]);
  expect(current()?.kind).toBe("role");
});

test("unmanaged roles only exempt pre-onboarding members when no verification role is required", () => {
  update({ verification_level: 4 });
  member([managed]);
  expect(current()?.kind).toBe("phone");
  member([regular]);
  expect(current()).toBeUndefined();
  update({ features: ["GUILD_ONBOARDING_EVER_ENABLED"] });
  expect(current()?.kind).toBe("phone");
  member([regular], { joined_at: "2022-10-01T04:30:00Z" });
  expect(current()).toBeUndefined();
  update({ verification_role_id: regular });
  expect(current()?.kind).toBe("phone");
});

test("owner and bypass flag exempt both conditions; staff only skips verification level", () => {
  update({ owner_id: id, verification_role_id: required, verification_level: 4 });
  expect(current()).toBeUndefined();
  update({ owner_id: "2" });
  member([], { flags: 4 });
  expect(current()).toBeUndefined();
  member([], { flags: 0 });
  user({ flags: 1 });
  expect(current()?.kind).toBe("role");
  member([required]);
  expect(current()).toBeUndefined();
});

test("membership and account deadlines wake the channel at their exact boundaries without another event", () => {
  update({ verification_level: 3, joined_at: new Date(now - 9 * 60_000).toISOString() });
  expect(current()).toMatchObject({ kind: "member", deadline: now + 60_000 });
  const observed: (string | undefined)[] = [];
  const stop = useGuildStore.subscribe(() => observed.push(current()?.kind));
  try {
    vi.advanceTimersByTime(59_999);
    expect(current()?.kind).toBe("member");
    vi.advanceTimersByTime(1);
    expect(observed).toEqual(["account"]);
    vi.advanceTimersByTime(239_999);
    expect(current()?.kind).toBe("account");
    vi.advanceTimersByTime(1);
    expect(observed).toEqual(["account", undefined]);
    expect(current()).toBeUndefined();
  } finally { stop(); }
});

test("an old session's timer cannot republish access after reconnect", () => {
  update({ verification_level: 2 });
  expect(current()?.kind).toBe("account");
  ready();
  update({ verification_role_id: required });
  const notify = vi.fn();
  const stop = useGuildStore.subscribe(notify);
  try {
    vi.advanceTimersByTime(300_000);
    expect(notify).not.toHaveBeenCalled();
    expect(current()?.kind).toBe("role");
  } finally { stop(); }
});
