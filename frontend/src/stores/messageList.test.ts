import { afterEach, describe, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { hasFlag, MessageFlags } from "@/views/chat/constants";
import { emit, getChannelMessages } from "./index";
import { emptyChannel, KEPT_MESSAGES, loadStart, loadSuccess, LOADED_LIMIT, pollVote, react, receive, remove, sendFailed, trim, type ClientMessage } from "./messageList";

vi.mock("@/platform/native", () => ({
  DiscordService: { gatewaySend: vi.fn(async () => undefined) },
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const msg = (id: string, extra: Partial<Message> = {}): Message => ({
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
  ...extra,
});

const ids = (cm: { messages: Message[] }) => cm.messages.map((m) => m.id);

describe("message list", () => {
  test("messages that arrive while the last page loads are kept, but only if it is the last one", () => {
    const detached = { ...loadSuccess(emptyChannel("c"), { messages: [msg("10")], kind: "initial", limit: 50 }), hasMoreAfter: true };
    let loading = loadStart(detached, "after");
    for (const id of ["30", "31"]) loading = receive(loading, msg(id));
    loading = remove(loading, new Set(["31"]));
    expect(ids(loading)).toEqual(["10"]);
    expect(ids(loadSuccess(loading, { messages: [msg("20")], kind: "after", limit: 2 }))).toEqual(["10", "20", "30"]);
    expect(ids(loadSuccess(loading, { messages: [msg("20"), msg("25")], kind: "after", limit: 2 }))).toEqual(["10", "20", "25"]);
  });

  test("initial page is stored oldest first with hasMoreBefore on a full page", () => {
    const cm = loadSuccess(emptyChannel("c"), { messages: [msg("30"), msg("20"), msg("10")], kind: "initial", limit: 3 });
    expect(ids(cm)).toEqual(["10", "20", "30"]);
    expect(cm.hasMoreBefore).toBe(true);
    expect(cm.hasMoreAfter).toBe(false);
  });

  test("older pages merge in order without duplicates", () => {
    let cm = loadSuccess(emptyChannel("c"), { messages: [msg("30"), msg("20")], kind: "initial", limit: 2 });
    cm = loadSuccess(cm, { messages: [msg("20"), msg("5")], kind: "before", limit: 50 });
    expect(ids(cm)).toEqual(["5", "20", "30"]);
    expect(cm.hasMoreBefore).toBe(false);
  });

  test("snowflakes of different length order numerically", () => {
    const cm = loadSuccess(emptyChannel("c"), { messages: [msg("100"), msg("99")], kind: "initial", limit: 50 });
    expect(ids(cm)).toEqual(["99", "100"]);
  });

  test("new messages only append when the present is loaded", () => {
    const history = { ...loadSuccess(emptyChannel("c"), { messages: [msg("10")], kind: "initial", limit: 50 }), hasMoreAfter: true };
    expect(ids(receive(history, msg("11")))).toEqual(["10"]);
    const present = loadSuccess(emptyChannel("c"), { messages: [msg("10")], kind: "initial", limit: 50 });
    expect(ids(receive(present, msg("11")))).toEqual(["10", "11"]);
  });

  test("the server echo replaces the pending send with the same nonce", () => {
    let cm = loadSuccess(emptyChannel("c"), { messages: [msg("10")], kind: "initial", limit: 50 });
    const pending: ClientMessage = { ...msg("500", { nonce: "500" }), state: "SENDING" };
    cm = receive(cm, pending);
    expect(cm.messages.at(-1)?.state).toBe("SENDING");
    cm = receive(cm, msg("600", { nonce: "500" }));
    expect(ids(cm)).toEqual(["10", "600"]);
    expect(cm.messages.every((m) => m.state == null)).toBe(true);
  });

  test("only sending a new message at the end of the list requests a scroll to the bottom", () => {
    let cm = loadSuccess(emptyChannel("c"), { messages: [msg("10")], kind: "initial", limit: 50 });
    cm = receive(cm, msg("20", { nonce: "20" }));
    expect(cm.lastSendId).toBeUndefined();
    cm = receive(cm, { ...msg("30", { nonce: "30" }), state: "SENDING" });
    cm = receive(cm, msg("40", { nonce: "30" }));
    cm = receive(cm, msg("50"));
    cm = receive(cm, { ...msg("15", { nonce: "15" }), state: "SENDING" });
    expect(cm.lastSendId).toBe("30");
    expect(ids(cm)).toEqual(["10", "15", "20", "40", "50"]);
  });

  test("jumping back to the present preserves messages delivered ahead of the history response", () => {
    let cm = loadSuccess(emptyChannel("c"), { kind: "around", around: "4", limit: 4, messages: [msg("5"), msg("4"), msg("3")] });
    cm = receive(cm, { ...msg("50", { nonce: "50" }), state: "SENDING" });
    cm = loadStart(cm, "initial");
    cm = receive(cm, msg("51", { nonce: "50" }));
    cm = receive(cm, msg("52"));
    cm = loadSuccess(cm, { kind: "initial", messages: [msg("40")], limit: 50 });
    expect(ids(cm)).toEqual(["40", "51", "52"]);
    expect(cm.hasMoreAfter).toBe(false);
    cm = loadSuccess(cm, { kind: "initial", messages: [msg("55")], limit: 50 });
    expect(ids(cm)).toEqual(["55"]);
  });

  test("a history page can confirm a pending send before its gateway echo, but only for the same author", () => {
    const pending = receive(emptyChannel("c"), { ...msg("50", { nonce: "50" }), state: "SENDING" });
    const mine = msg("52", { nonce: "50" });
    const other = msg("51", { nonce: "50", author: { ...mine.author, id: "someone-else" } });
    const cm = loadSuccess(pending, { kind: "initial", messages: [other], limit: 50 });
    expect(ids(cm)).toEqual(["50", "51"]);
    const echoed = receive(pending, other);
    expect(ids(echoed)).toEqual(["50", "51"]);
    const confirmed = loadSuccess(echoed, { kind: "initial", messages: [mine, other], limit: 50 });
    expect(ids(confirmed)).toEqual(["51", "52"]);
    expect(ids(receive(confirmed, mine))).toEqual(["51", "52"]);
  });

  test("dropping older messages keeps unsent ones and lets them load again", () => {
    const failed: ClientMessage = { ...msg("15", { nonce: "15" }), state: "SEND_FAILED" };
    const page = { messages: ["50", "40", "30", "20", "10"].map((id) => msg(id)), kind: "initial", limit: 50 } as const;
    const cm = trim(receive(loadSuccess(emptyChannel("c"), page), failed), 4, 6);
    expect(ids(cm)).toEqual(["15", "40", "50"]);
    expect(cm).toMatchObject({ hasMoreBefore: true, hasMoreAfter: false });
    expect(ids(loadSuccess(cm, { messages: [msg("30"), msg("20"), msg("10")], kind: "before", limit: 50 }))).toEqual(["10", "15", "20", "30", "40", "50"]);
  });

  test("dropping newer messages leaves the present until it is loaded again", () => {
    const page = { messages: ["40", "30", "20", "10"].map((id) => msg(id)), kind: "initial", limit: 50 } as const;
    let cm = trim(loadSuccess(emptyChannel("c"), page), 0, 2);
    cm = receive(cm, msg("50"));
    expect(ids(cm)).toEqual(["10", "20"]);
    expect(cm).toMatchObject({ hasMoreBefore: false, hasMoreAfter: true });
    cm = loadSuccess(cm, { messages: [msg("50"), msg("40"), msg("30")], kind: "after", limit: 50 });
    expect(ids(receive(cm, msg("60")))).toEqual(["10", "20", "30", "40", "50", "60"]);
  });

  test("a stream without history never expects other pages", () => {
    const messages = ["10", "20", "30"].map((id) => msg(id));
    const cm = trim({ ...emptyChannel("c"), messages, ready: true, liveOnly: true, hasMoreBefore: false }, 1, 2);
    expect(ids(cm)).toEqual(["20", "30"]);
    expect(cm).toMatchObject({ hasMoreBefore: false, hasMoreAfter: false });
  });

  test("a busy channel stays bounded while nobody looks at it", () => {
    let cm = loadSuccess(emptyChannel("c"), { messages: [msg("1")], kind: "initial", limit: 50 });
    for (let id = 2; id <= 2000; id++) {
      cm = receive(cm, msg(String(id)));
      expect(cm.messages.length).toBeLessThanOrEqual(LOADED_LIMIT + KEPT_MESSAGES);
    }
    expect(cm.messages.at(-1)?.id).toBe("2000");
    expect(cm).toMatchObject({ hasMoreBefore: true, hasMoreAfter: false });
  });

  test("failed sends are marked and kept", () => {
    let cm = receive(emptyChannel("c"), { ...msg("500", { nonce: "500" }), state: "SENDING" });
    cm = sendFailed(cm, "500", 50013, "Missing Permissions");
    expect(cm.messages[0]).toMatchObject({ state: "SEND_FAILED", failureCode: 50013 });
  });

  test("a DM recipient can react once per kind, even with the same emoji", () => {
    const event = { emoji: { id: null, name: "thumbsup" }, user_id: "other" };
    const plain = react(msg("500"), event, true, "me", true);
    const burst = { ...event, burst: true };
    const both = react(plain, burst, true, "me", true);
    expect(react(both, burst, true, "me", true).reactions).toMatchObject([{ count_details: { normal: 1, burst: 1 } }]);
    const remaining = react(both, event, false, "me", true);
    expect(react(remaining, event, false, "me", true).reactions).toMatchObject([{ count_details: { normal: 0, burst: 1 } }]);
    expect(react(remaining, burst, false, "me", true).reactions).toEqual([]);
  });

  test("reactions count, toggle me and drop at zero", () => {
    const e = { emoji: { id: null, name: "👍" }, user_id: "me", type: 0 };
    let message = react(msg("10"), e, true, "me");
    message = react(message, { ...e, user_id: "other" }, true, "me");
    expect(message.reactions?.[0]).toMatchObject({ count: 2, me: true });
    message = react(message, e, true, "me");
    expect(message.reactions?.[0].count).toBe(2);
    message = react(message, e, false, "me");
    message = react(message, { ...e, user_id: "other" }, false, "me");
    expect(message.reactions).toEqual([]);
  });
});

describe("ephemeral replies", () => {
  const reply = (id: string) => msg(id, { flags: MessageFlags.EPHEMERAL | MessageFlags.LOADING });
  const ready = () => emit("READY", { user: { id: "me" }, guilds: [], private_channels: [{ id: "c", type: 1, recipient_ids: ["u"] }] });
  const load = () => emit("LOAD_MESSAGES_SUCCESS", { channelId: "c", kind: "initial", limit: 50, messages: [msg("10")] });
  const current = () => getChannelMessages("c");

  afterEach(() => emit("LOGOUT", null));

  test("unopened replies enter the window as older pages are loaded without counting toward the limit", () => {
    let cm = receive(emptyChannel("c"), reply("9"));
    cm = receive(cm, reply("25"));
    expect(cm.ready).toBe(false);
    expect(ids(cm)).toEqual([]);
    cm = loadSuccess(cm, { kind: "initial", messages: [msg("30"), msg("20")], limit: 2 });
    expect(ids(cm)).toEqual(["20", "25", "30"]);
    expect(cm.hasMoreBefore).toBe(true);
    cm = loadSuccess(cm, { kind: "before", messages: [msg("10")], limit: 2 });
    expect(ids(cm)).toEqual(["9", "10", "20", "25", "30"]);
    expect(cm.hasMoreBefore).toBe(false);
  });

  test("a jump hides replies until the last page, including replies edited or deleted while away", () => {
    ready();
    load();
    emit("MESSAGE_CREATE", reply("12"));
    expect(ids(current())).toEqual(["10", "12"]);
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c", kind: "around", around: "4", limit: 4, messages: [msg("5"), msg("4"), msg("3")] });
    emit("MESSAGE_CREATE", reply("14"));
    emit("MESSAGE_CREATE", reply("16"));
    emit("MESSAGE_UPDATE", { channel_id: "c", id: "12", content: "done", flags: MessageFlags.EPHEMERAL });
    emit("MESSAGE_DELETE_BULK", { channel_id: "c", ids: ["14", "16"] });
    expect(ids(current())).toEqual(["3", "4", "5"]);
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c", kind: "after", limit: 2, messages: [msg("10")] });
    expect(ids(current())).toEqual(["3", "4", "5", "10", "12"]);
    expect(current().messages.at(-1)).toMatchObject({ content: "done", flags: MessageFlags.EPHEMERAL });
    emit("MESSAGE_DELETE", { channel_id: "c", id: "12" });
    load();
    expect(ids(current())).toEqual(["10"]);
  });

  test("only the last 50 distinct replies survive refresh alongside pending sends", () => {
    let cm = receive(emptyChannel("c"), { ...msg("100", { nonce: "100" }), state: "SENDING" });
    for (let id = 1; id <= 51; id++) cm = receive(cm, reply(String(id)));
    cm = receive(cm, { ...reply("2"), content: "updated", nonce: "100" });
    cm = loadSuccess(cm, { kind: "initial", messages: [], limit: 50 });
    expect(cm.messages.filter((m) => hasFlag(m.flags, MessageFlags.EPHEMERAL))).toHaveLength(50);
    expect(cm.messages[0]).toMatchObject({ id: "2", content: "updated" });
    expect(cm.messages.at(-1)).toMatchObject({ id: "100", state: "SENDING" });
    expect(cm.hasMoreBefore).toBe(false);
  });

  test("the live window evicts old private replies and keeps edited replies private", () => {
    ready();
    load();
    for (let id = 11; id <= 61; id++) emit("MESSAGE_CREATE", reply(String(id)));
    emit("MESSAGE_UPDATE", { channel_id: "c", id: "61", content: "done", flags: 0 });
    expect(ids(current()).slice(0, 2)).toEqual(["10", "12"]);
    expect(current().messages.at(-1)).toMatchObject({ content: "done", flags: MessageFlags.EPHEMERAL });
  });

  test("reopening a deleted channel, READY and logout discard unseen replies", () => {
    ready();
    emit("MESSAGE_CREATE", reply("11"));
    emit("CHANNEL_DELETE", { id: "c" });
    emit("MESSAGE_CREATE", reply("12"));
    emit("CHANNEL_CREATE", { id: "c", type: 1, recipient_ids: ["u"] });
    load();
    expect(ids(current())).toEqual(["10"]);
    emit("MESSAGE_CREATE", reply("13"));
    ready();
    load();
    expect(ids(current())).toEqual(["10"]);
    emit("MESSAGE_CREATE", reply("14"));
    emit("LOGOUT", null);
    load();
    expect(ids(current())).toEqual(["10"]);
  });

  test("revoking history removes old replies but leaves live feedback available", () => {
    emit("READY", { user: { id: "me" }, guilds: [{ id: "g", owner_id: "other", roles: [{ id: "g", permissions: "66560" }], channels: [{ id: "c", type: 0 }] }] });
    load();
    emit("MESSAGE_CREATE", reply("11"));
    expect(ids(current())).toEqual(["10", "11"]);
    emit("CHANNEL_UPDATE", { id: "c", permission_overwrites: [{ id: "me", type: 1, deny: "65536", allow: "0" }] });
    emit("MESSAGE_CREATE", reply("12"));
    expect(ids(current())).toEqual(["12"]);
    emit("CHANNEL_UPDATE", { id: "c", permission_overwrites: [] });
    load();
    expect(ids(current())).toEqual(["10", "12"]);
  });
});

describe("poll votes", () => {
  const withPoll = () =>
    loadSuccess(emptyChannel("c"), {
      messages: [
        msg("10", {
          poll: {
            question: { text: "q" },
            answers: [{ answer_id: 1, poll_media: { text: "a" } }, { answer_id: 2, poll_media: { text: "b" } }],
            expiry: null,
            allow_multiselect: false,
            layout_type: 1,
            results: { is_finalized: false, answer_counts: [{ id: 1, count: 2, me_voted: false }] },
          },
        }),
      ],
      kind: "initial",
      limit: 50,
    });
  const counts = (cm: ReturnType<typeof withPoll>) => cm.messages[0].poll?.results?.answer_counts;

  test("votes create entries, count others and mark own votes", () => {
    let cm = pollVote(withPoll(), { messageId: "10", answerId: 2, userId: "me" }, true, "me");
    expect(counts(cm)).toEqual([{ id: 1, count: 2, me_voted: false }, { id: 2, count: 1, me_voted: true }]);
    cm = pollVote(cm, { messageId: "10", answerId: 1, userId: "other" }, true, "me");
    expect(counts(cm)?.[0]).toEqual({ id: 1, count: 3, me_voted: false });
  });

  test("the gateway echo of an optimistic own vote counts once", () => {
    let cm = pollVote(withPoll(), { messageId: "10", answerId: 1, userId: "me" }, true, "me");
    cm = pollVote(cm, { messageId: "10", answerId: 1, userId: "me" }, true, "me");
    expect(counts(cm)?.[0]).toEqual({ id: 1, count: 3, me_voted: true });
    cm = pollVote(cm, { messageId: "10", answerId: 1, userId: "me" }, false, "me");
    cm = pollVote(cm, { messageId: "10", answerId: 1, userId: "me" }, false, "me");
    expect(counts(cm)?.[0]).toEqual({ id: 1, count: 2, me_voted: false });
  });

  test("answers reaching zero votes are dropped", () => {
    let cm = pollVote(withPoll(), { messageId: "10", answerId: 1, userId: "a" }, false, "me");
    cm = pollVote(cm, { messageId: "10", answerId: 1, userId: "b" }, false, "me");
    expect(counts(cm)).toEqual([]);
  });
});
