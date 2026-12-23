import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import type { APIResponse } from "@/platform/types";

interface Deferred {
  resolve(v: APIResponse<Message[]>): void;
  reject(e: unknown): void;
}

const pending: Deferred[] = [];

vi.mock("@/platform/native", () => ({
  DiscordService: {
    gatewaySend: vi.fn(async () => undefined),
    fetchMessages: vi.fn(
      () =>
        new Promise<APIResponse<Message[]>>((resolve, reject) => {
          pending.push({ resolve, reject });
        }),
    ),
  },
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (u: string) => u,
}));

const { emit } = await import("../dispatcher");
await import("../index");
const { getChannelMessages } = await import("../message");
const { loadMessages } = await import("./messages");

const msg = (id: string): Message => ({
  id,
  channel_id: "c",
  author: { id: "u", username: "u", discriminator: "0", global_name: null, avatar: null },
  content: id,
  timestamp: "",
  edited_timestamp: null,
  tts: false,
  mention_everyone: false,
  mentions: [],
  mention_roles: [],
  attachments: [],
  embeds: [],
  pinned: false,
  type: 0,
});
const ok = (...ids: string[]): APIResponse<Message[]> => ({ status: 200, body: ids.map(msg) });
const ids = (channelId: string) => getChannelMessages(channelId).messages.map((m) => m.id);

beforeEach(() => {
  pending.length = 0;
  emit("READY", {
    user: { id: "me", username: "me", discriminator: "0", global_name: null, avatar: null },
    private_channels: ["a", "b", "c"].map((id) => ({ id, type: 1, recipient_ids: ["u"] })),
    guilds: [],
  });
});

describe("loadMessages races", () => {
  test("an initial page arriving after a newer jump does not replace the jump", async () => {
    const initial = loadMessages("c");
    const jump = loadMessages("c", { around: "500" });
    pending[1].resolve(ok("501", "500", "499"));
    await jump;
    pending[0].resolve(ok("900", "899"));
    await initial;
    const cm = getChannelMessages("c");
    expect(ids("c")).toEqual(["499", "500", "501"]);
    expect(cm.jumpTargetId).toBe("500");
    expect(cm.loading).toBeNull();
  });

  test("a superseded load that fails neither marks an error nor rejects", async () => {
    const before = loadMessages("c", { before: "100" });
    const jump = loadMessages("c", { around: "500" });
    pending[0].reject(new Error("network"));
    await expect(before).resolves.toBeUndefined();
    expect(getChannelMessages("c").error).toBe(false);
    expect(getChannelMessages("c").loading).toBe("around");
    pending[1].resolve(ok("500"));
    await jump;
    expect(getChannelMessages("c")).toMatchObject({ loading: null, error: false, jumpTargetId: "500" });
  });

  test("a stale HTTP error status is ignored too", async () => {
    const older = loadMessages("c");
    const newer = loadMessages("c");
    pending[1].resolve(ok("10"));
    await newer;
    pending[0].resolve({ status: 500, body: [] });
    await expect(older).resolves.toBeUndefined();
    expect(getChannelMessages("c")).toMatchObject({ error: false, ready: true });
  });

  test("a response from before a new session (READY) is dropped", async () => {
    const load = loadMessages("c");
    emit("READY", { user: { id: "other", username: "other", discriminator: "0", global_name: null, avatar: null }, guilds: [] });
    pending[0].resolve(ok("10"));
    await load;
    expect(getChannelMessages("c").ready).toBe(false);
    expect(ids("c")).toEqual([]);
  });

  test("a response after logout cannot repopulate history while the next account signs in", async () => {
    const load = loadMessages("c");
    emit("LOGOUT", null);
    pending[0].resolve(ok("10"));
    await load;
    expect(ids("c")).toEqual([]);
  });

  test("loads of different channels do not interfere", async () => {
    const a = loadMessages("a");
    const b = loadMessages("b");
    pending[1].resolve({ status: 200, body: [{ ...msg("20"), channel_id: "b" }] });
    pending[0].resolve({ status: 200, body: [{ ...msg("10"), channel_id: "a" }] });
    await Promise.all([a, b]);
    expect(ids("a")).toEqual(["10"]);
    expect(ids("b")).toEqual(["20"]);
  });

  test("a deleted and reopened DM cannot absorb an older load", async () => {
    const load = loadMessages("c");
    emit("CHANNEL_DELETE", { id: "c" });
    emit("CHANNEL_CREATE", { id: "c", type: 1, recipient_ids: ["u"] });
    pending[0].resolve(ok("10"));
    await load;
    expect(ids("c")).toEqual([]);
    expect(getChannelMessages("c").ready).toBe(false);
  });

  test("revoking parent history clears old pages and jumps but preserves new live messages", async () => {
    emit("READY", {
      user: { id: "me" },
      guilds: [{ id: "g", owner_id: "other", roles: [{ id: "g", permissions: "66560" }], channels: [{ id: "parent", type: 16 }],
        threads: [{ id: "c", type: 19, parent_id: "parent" }] }],
      read_state: { entries: [{ id: "c", last_message_id: "10" }] },
      cached_messages: { c: [msg("10")] },
    });
    expect(ids("c")).toEqual(["10"]);
    const load = loadMessages("c", { around: "9" });
    emit("CHANNEL_UPDATE", { id: "parent", permission_overwrites: [{ id: "me", type: 1, deny: "65536", allow: "0" }] });
    expect(ids("c")).toEqual([]);
    await loadMessages("c", { around: "10" });
    expect(pending).toHaveLength(1);
    emit("MESSAGE_CREATE", { ...msg("11"), guild_id: "g" });
    emit("GUILD_UPDATE", { id: "g", name: "Renamed" });
    expect(ids("c")).toEqual(["11"]);
    emit("CHANNEL_UPDATE", { id: "parent", permission_overwrites: [] });
    pending[0].resolve(ok("9"));
    await load;
    expect(ids("c")).toEqual(["11"]);
    expect(getChannelMessages("c")).toMatchObject({ cached: true, loading: null, jumpTargetId: null });
    const restore = loadMessages("c");
    pending[1].resolve(ok("12", "11"));
    await restore;
    expect(ids("c")).toEqual(["11", "12"]);
  });

  test("losing a private thread discards messages and a pending page", async () => {
    const thread = { id: "c", type: 12, parent_id: "p", guild_id: "g" };
    emit("READY", {
      user: { id: "me" },
      guilds: [{ id: "g", owner_id: "other", roles: [{ id: "g", permissions: "66560" }], channels: [{ id: "p", type: 0 }],
        threads: [{ ...thread, member: { user_id: "me" } }] }],
      cached_messages: { c: [msg("10")] },
    });
    expect(ids("c")).toEqual(["10"]);
    const load = loadMessages("c");
    emit("THREAD_LIST_SYNC", { guild_id: "g", threads: [thread], members: [] });
    pending[0].resolve(ok("11"));
    await load;
    expect(ids("c")).toEqual([]);
    expect(getChannelMessages("c").ready).toBe(false);
    await loadMessages("c");
    expect(pending).toHaveLength(1);
  });

  test("losing the everyone role cancels a page even if the role returns before the response", async () => {
    const role = { id: "g", permissions: "66560" };
    emit("READY", {
      user: { id: "me" },
      guilds: [{ id: "g", roles: [role], channels: [{ id: "c", type: 0 }] }],
      cached_messages: { c: [msg("10")] },
    });
    expect(ids("c")).toEqual(["10"]);
    const load = loadMessages("c", { around: "9" });
    emit("GUILD_ROLE_DELETE", { guild_id: "g", role_id: "g" });
    expect(ids("c")).toEqual([]);
    emit("GUILD_ROLE_CREATE", { guild_id: "g", role });
    pending[0].resolve(ok("9"));
    await load;
    expect(ids("c")).toEqual([]);
    expect(getChannelMessages("c").ready).toBe(false);
  });

  test("a stale mention cannot restore a role that granted message history", async () => {
    emit("READY", {
      user: { id: "me" },
      guilds: [{ id: "g", owner_id: "other", channels: [{ id: "c", type: 0 }],
        roles: [{ id: "g", permissions: "1024" }, { id: "reader", permissions: "65536" }],
        members: [{ user_id: "me", roles: ["reader"] }] }],
      cached_messages: { c: [msg("10")] },
    });
    expect(ids("c")).toEqual(["10"]);
    emit("GUILD_MEMBER_UPDATE", { guild_id: "g", user: { id: "me" }, roles: [] });
    expect(ids("c")).toEqual([]);
    emit("MESSAGE_CREATE", { ...msg("11"), guild_id: "g", mentions: [{ id: "me", member: { roles: ["reader"] } }] });
    await loadMessages("c");
    expect(pending).toHaveLength(0);
    expect(ids("c")).toEqual(["11"]);
  });

  test("a response for another channel is never shown or cached", async () => {
    const load = loadMessages("a");
    pending[0].resolve(ok("10"));
    await expect(load).rejects.toThrow("different channel");
    expect(ids("a")).toEqual([]);
    expect(getChannelMessages("a")).toMatchObject({ loading: null, error: true });
  });

  test("a retry after a rejected load applies", async () => {
    const first = loadMessages("c");
    pending[0].reject(new Error("network"));
    await expect(first).rejects.toThrow("network");
    expect(getChannelMessages("c")).toMatchObject({ error: true, loading: null });
    const retry = loadMessages("c");
    expect(getChannelMessages("c")).toMatchObject({ error: false, loading: "initial" });
    pending[1].resolve(ok("11", "10"));
    await retry;
    expect(getChannelMessages("c")).toMatchObject({ error: false, loading: null, ready: true });
    expect(ids("c")).toEqual(["10", "11"]);
  });

  test("an API error of the latest load rejects with DiscordAPIError", async () => {
    const load = loadMessages("c");
    pending[0].resolve({ status: 403, body: { code: 50001, message: "Missing Access" } as unknown as Message[] });
    await expect(load).rejects.toMatchObject({ name: "DiscordAPIError", status: 403, code: 50001 });
    expect(getChannelMessages("c").error).toBe(true);
  });
});
