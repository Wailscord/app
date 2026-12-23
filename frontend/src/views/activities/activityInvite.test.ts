import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { friendInviteReview, inviteToParty, partyRecipients, sendActivityShare, sendWhiteboardMoment } from "./activityInvite";

const io = vi.hoisted(() => ({ send: vi.fn(), request: vi.fn(), share: vi.fn(), board: vi.fn() }));
vi.mock("@/platform/native", () => ({
  AppService: { sendMainActivityInvite: io.send, sendMainActivityShare: io.share },
  DiscordService: { request: io.request, requestWithOptions: io.request, sendEmbeddedActivityMoment: io.board },
  proxied: (s: string) => s,
}));

const group = { id: "202", type: 3, name: "Players", recipient_ids: ["2", "3"] };
const friend = { id: "5", username: "friend" };
const guild = { id: "10", owner_id: "1", name: "Club", roles: [], members: [{ user_id: "1", roles: [] }], channels: [
  { id: "21", guild_id: "10", type: 0, name: "games" }, { id: "22", guild_id: "10", type: 4, name: "games-category" },
  { id: "23", guild_id: "10", type: 2, name: "games voice" },
] };
const recipients = (query = "") => partyRecipients("1", "42", query, 40);

beforeEach(() => {
  io.send.mockResolvedValue({ status: 200, body: null });
  emit("READY", { user: { id: "1", username: "local" }, users: [{ id: "2", username: "guest" }, { id: "3", username: "team" },
    { id: "4", username: "hidden" }, friend, { id: "6", username: "robot", bot: true }],
    relationships: [{ id: "5", type: 1, user: friend }], session_id: "here", auth_session_id_hash: "account", guilds: [guild],
    private_channels: [{ id: "201", type: 1, recipient_ids: ["2"] }, group, { id: "204", type: 1, recipient_ids: ["4"], is_spam: true },
      { id: "206", type: 1, recipient_ids: ["6"] }] });
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test.each(["server", "group", "direct"])("an Activity friend review binds the original contact and joined %s", (kind) => {
  const app = { id: "42", name: "Orbit", embedded_surfaces: [0] };
  const guildId = kind === "server" ? "10" : undefined;
  const channelId = guildId ? "21" : kind === "group" ? "202" : "201";
  const room = { guildId, channelId, instanceId: `${guildId ? "gc" : "pc"}:${channelId}:900` };
  const instance = {
    application_id: app.id, launch_id: "900", composite_instance_id: room.instanceId,
    location: { id: channelId, guild_id: guildId, channel_id: channelId, kind: guildId ? "gc" : "pc" },
    participants: [{ user_id: "1", session_id: "here" }],
  };
  expect(friendInviteReview(app, room, "5")).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  for (const id of ["1", "2", "4", "6", "7"]) expect(friendInviteReview(app, room, id)).toBeUndefined();
  const review = friendInviteReview(app, room, "5");
  if (kind === "direct") {
    expect(review).toBeUndefined();
    return;
  }
  expect(review?.source).toBe(guildId ? "Club / games" : "Players");
  expect(review?.current()).toBe(true);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [{ user_id: "1", session_id: "another" }] });
  expect(review?.current()).toBe(false);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  emit("RELATIONSHIP_REMOVE", { id: "5" });
  expect(review?.current()).toBe(false);
  expect(friendInviteReview(app, room, "5")).toBeUndefined();
  expect(io.request).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});

test("the initial list is private chats only, search adds friends and sendable server text channels", () => {
  expect(recipients().map((r) => r.label).sort()).toEqual(["Players", "guest"]);
  expect(recipients("FRIEND").map((r) => r.key)).toEqual(["user:5"]);
  expect(recipients("games").map((r) => r.key)).toEqual(["channel:21"]);
  expect(recipients("hidden")).toEqual([]);
  expect(recipients("robot")).toEqual([]);
  expect(io.request).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});

test("link sharing includes missing DMs and voice chats but only delivers the bound, reviewed audience", async () => {
  const links = (query: string) => partyRecipients("1", "42", query, 40, "link");
  expect(links("").map((r) => r.label).sort()).toEqual(["Players", "friend", "guest"]);
  expect(links("games").map((r) => r.key)).toEqual(["channel:21", "channel:23"]);
  const row = links("voice")[0];
  expect(row.detail).toBe("Club");
  expect(io.share).not.toHaveBeenCalled();
  await sendActivityShare("frame", "review", "1", row, () => {}, "Next round?");
  expect(io.share.mock.calls).toEqual([["frame", "review", "23", { type: 2, guildId: "10" }, "Next round?"]]);
  emit("CHANNEL_UPDATE", { id: "23", guild_id: "10", type: 2, name: "elsewhere" });
  await expect(sendActivityShare("frame", "review", "1", row, () => {})).rejects.toThrow("Failed to send invite");
  expect(io.share).toHaveBeenCalledTimes(1);
  expect(io.request).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});

test("moments require attachment access at selection and again when sending", async () => {
  const moments = (query: string) => partyRecipients("1", "42", query, 40, "moment");
  expect(moments("").map((r) => r.label).sort()).toEqual(["Players", "friend", "guest"]);
  expect(moments("games").map((r) => r.key)).toEqual(["channel:21", "channel:23"]);
  const row = moments("voice")[0];
  emit("GUILD_UPDATE", { ...guild, owner_id: "8", roles: [{ id: "10", permissions: "3072" }] });
  expect(moments("games")).toEqual([]);
  expect(partyRecipients("1", "42", "games", 40, "link").map((r) => r.key)).toEqual(["channel:21", "channel:23"]);
  await expect(sendActivityShare("frame", "review", "1", row, () => {})).rejects.toThrow("Failed to send invite");
  expect(io.share).not.toHaveBeenCalled();
});

test("Whiteboard sends a reviewed moment to an announcement chat without passing a file or text", async () => {
  emit("CHANNEL_CREATE", { id: "25", guild_id: "10", type: 5, name: "news" });
  emit("CHANNEL_CREATE", { id: "26", guild_id: "10", type: 15, name: "news forum" });
  const rows = partyRecipients("1", "42", "news", 40, "moment");
  expect(rows.map((r) => r.key)).toEqual(["channel:25"]);
  expect(partyRecipients("1", "42", "news", 40, "link")).toEqual([]);
  const signal = new AbortController().signal;
  io.board.mockResolvedValue({ status: 200, body: null });
  await sendWhiteboardMoment("lease", "review", "1", rows[0], () => {}, signal);
  expect(io.board.mock.calls).toEqual([["1", "lease", "review", "25", { type: 5, guildId: "10" }, signal]]);
  expect(io.request).not.toHaveBeenCalled();
  expect(io.share).not.toHaveBeenCalled();
});

test("a moment cannot follow a changed group roster", async () => {
  const row = partyRecipients("1", "42", "players", 40, "moment")[0];
  emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["2", "5"] });
  await expect(sendActivityShare("frame", "review", "1", row, () => {})).rejects.toThrow("Failed to send invite");
  await expect(sendWhiteboardMoment("lease", "review", "1", row, () => {}, new AbortController().signal)).rejects.toThrow("Failed to send invite");
  expect(io.share).not.toHaveBeenCalled();
  expect(io.board).not.toHaveBeenCalled();
});

test("aborting review while opening a DM prevents link delivery", async () => {
  const row = partyRecipients("1", "42", "friend", 40, "link")[0];
  const controller = new AbortController();
  io.request.mockImplementation(async () => {
    controller.abort();
    return { status: 200, body: { id: "205", type: 1, recipient_ids: ["5"] } };
  });
  await expect(sendActivityShare("frame", "review", "1", row, () => controller.signal.throwIfAborted()))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(io.share).not.toHaveBeenCalled();
});

test.each(["blocked", "ignored", "replaced", "renamed", "expired", "unchanged"])("revalidates the reviewed group when %s", async (reason) => {
  const row = recipients("players")[0];
  if (reason === "blocked") emit("RELATIONSHIP_ADD", { id: "3", type: 2 });
  if (reason === "ignored") emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  if (reason === "replaced") emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["2", "5"] });
  if (reason === "renamed") emit("CHANNEL_UPDATE", { ...group, name: "Public" });
  const send = inviteToParty("window", "prompt", "1", row, () => { if (reason === "expired") throw new Error("expired"); });
  if (reason === "unchanged") {
    await send;
    expect(io.send.mock.calls).toEqual([["window", "prompt", "202", { type: 3, recipientIds: ["2", "3"] }]]);
  } else {
    await expect(send).rejects.toThrow(/Failed to send invite|expired/);
    expect(io.send).not.toHaveBeenCalled();
  }
});

test.each(["ok", "wrong peer", "logout", "ignored"])("a newly opened friend DM must still match the approved peer: %s", async (reason) => {
  const row = recipients("friend")[0];
  let current = true;
  io.request.mockImplementation(async () => {
    if (reason === "logout") current = false;
    if (reason === "ignored") emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "5" });
    return { status: 200, body: { id: "205", type: 1, recipient_ids: [reason === "wrong peer" ? "2" : "5"] } };
  });
  const send = inviteToParty("window", "prompt", "1", row, () => { if (!current) throw new Error("expired"); });
  if (reason === "ok") {
    await send;
    expect(io.send.mock.calls).toEqual([["window", "prompt", "205", { type: 1, recipientIds: ["5"] }]]);
  } else {
    await expect(send).rejects.toThrow(/Failed to send invite|expired/);
    expect(io.send).not.toHaveBeenCalled();
  }
});
