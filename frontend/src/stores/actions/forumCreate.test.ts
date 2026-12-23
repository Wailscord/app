import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { MessageFlags } from "@/views/chat/constants";
import { submitPost } from "@/views/forum/submitPost";
import { emit, getChannel, getStickers } from "../index";
import { useRolePreviewStore } from "../rolePreview";
import { assertForumPost, createForumPost } from "./channels";
import { GAME_INVITES } from "../forum";
import { gamePostTitle } from "./forumCreate";
import { gamePostParty } from "./gamePost";
import { cacheGameRecords } from "./statusGames";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), uploadAttachments: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const user = { id: "1", username: "author" };
const forum = { id: "110", guild_id: "100", type: ChannelType.GUILD_FORUM };
const media = { ...forum, type: ChannelType.GUILD_MEDIA };
const write = P.VIEW_CHANNEL | P.SEND_MESSAGES;
const draft = { name: "Garden", content: "Tulips", appliedTags: [] };
const upload = { id: "0", filename: "cover.png", uploaded_filename: "uploads/cover.png" };
const created = { id: "120", guild_id: forum.guild_id, parent_id: forum.id, type: ChannelType.PUBLIC_THREAD, owner_id: user.id };

function ready(parent: Channel = forum, permissions = write | P.ATTACH_FILES, sharing = true) {
  emit("READY", { user, session_id: "here", user_settings: { status: { showCurrentGame: sharing } },
    guilds: [{ id: forum.guild_id, owner_id: "2", channels: [parent],
    roles: [{ id: forum.guild_id, permissions: String(permissions) }], members: [{ user, roles: [] }],
    stickers: [{ id: "301", name: "Wave", type: 2, guild_id: forum.guild_id, format_type: 1, tags: "wave", available: true }],
  }] });
}

beforeEach(() => {
  ready();
  service.request.mockResolvedValue({ status: 201, body: created });
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.resetAllMocks();
  vi.useRealTimers();
});

function pending(filename: string, isThumbnail = false) {
  const file = new File([filename], filename, { type: "image/png" });
  return { id: filename, file, filename, isThumbnail, description: "", preview: null, spoiler: false };
}

const lobby = { ...forum, flags: GAME_INVITES, game_id: "44" };
const playing = { type: 0, name: "Moon", flags: 2, application_id: "45", session_id: "game", party: { id: "open", size: [1, 4] } };
function play(activity = playing, sharing = true) {
  ready(lobby, write, sharing);
  cacheGameRecords([{ id: "44", name: "Moon", linked_applications: [{ id: "45", type: 2 }] }]);
  emit("SESSIONS_REPLACE", [{ active: true, status: "online", activities: [activity] }]);
  return gamePostParty(lobby);
}

const looking = { name: "Co-op", content: "Co-op\nTwo more", appliedTags: [] };

test("a game post needs no game session, accepts 120 units, and derives its title only from line one", async () => {
  ready(lobby);
  expect(gamePostTitle(" \r\n Co-op  \r\nLate run")).toBe("Co-op");
  const content = "a".repeat(120), name = gamePostTitle(content);
  expect(name).toBe("a".repeat(100));
  await expect(createForumPost(lobby, { ...looking, content: content + "!", name })).rejects.toThrow();
  await expect(createForumPost(lobby, draft)).rejects.toThrow();
  await expect(createForumPost(lobby, { ...looking, attachments: [upload] })).rejects.toThrow();
  await createForumPost(lobby, { ...looking, name, content });
  expect(service.request).toHaveBeenCalledOnce();
  expect(service.request.mock.calls[0][3]).toMatchObject({ name, message: { content } });
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("a full, hidden, mismatched, unjoinable or embedded party is never offered", () => {
  expect(play({ ...playing, party: { id: "closed", size: [4, 4] } })).toBeUndefined();
  expect(play(playing, false)).toBeUndefined();
  expect(play({ ...playing, application_id: "55" })).toBeUndefined();
  expect(play({ ...playing, flags: 0 })).toBeUndefined();
  expect(play({ ...playing, flags: 258 })).toBeUndefined();
});

test("a linked public party is separate from the body and only UNKNOWN_SESSION retries once as plain text", async () => {
  const party = play();
  expect(party?.invite.applicationId).toBe("45");
  service.requestWithOptions.mockResolvedValueOnce({ status: 400, body: { code: 10020 } });
  await createForumPost(lobby, { ...looking, party });
  const params = ["POST", "/channels/110/threads", { use_nested_fields: ["true"] },
    { name: "Co-op", auto_archive_duration: 4320, applied_tags: [], message: { content: looking.content } }];
  expect(service.requestWithOptions.mock.calls).toEqual([[...params, { gameInvite: { account: "1", guild: "100", session: "here",
    channel: "110", game: "44", applicationId: "45", partyId: "open", activitySessionId: "game" } }]]);
  expect(service.request.mock.calls).toEqual([params]);
});

test.each(["denied", "changed game", "lost access", "new login"])("does not replay the party post after %s", async loss => {
  const party = play();
  service.requestWithOptions.mockImplementationOnce(() => {
    if (loss === "changed game") emit("CHANNEL_UPDATE", { ...lobby, game_id: "71" });
    if (loss === "lost access") emit("GUILD_MEMBER_REMOVE", { guild_id: lobby.guild_id, user });
    if (loss === "new login") emit("AUTH_SESSION_CHANGE", {});
    return { status: 400, body: { code: loss === "denied" ? 50013 : 10020 } };
  });
  await expect(createForumPost(lobby, { ...looking, party })).rejects.toThrow();
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
  expect(service.request).not.toHaveBeenCalled();
});

test("changing parties during MFA cannot attach the new party or silently downgrade to a text post", async () => {
  const party = play();
  service.requestWithOptions.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce((_challenge, verify) => {
    emit("SESSIONS_REPLACE", [{ active: true, activities: [{ ...playing, session_id: "changed" }] }]);
    return verify({ ticket: "fixture", mfa_type: "totp", data: "" });
  });
  await expect(createForumPost(lobby, { ...looking, party })).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).toHaveBeenCalledOnce();
  expect(service.request).not.toHaveBeenCalled();
});

test("a file-only media post uploads its custom thumbnail first without reordering the local draft", async () => {
  ready(media);
  const files = [pending("photo.png"), pending("cover.png", true)];
  const photo = { id: "1", filename: "photo.png", uploaded_filename: "uploads/photo.png" };
  service.uploadAttachments.mockResolvedValueOnce([{ ...upload }, photo]);
  await submitPost(media, { ...draft, content: "" }, files, () => true);
  expect(files[0].filename).toBe("photo.png");
  expect(service.uploadAttachments.mock.calls[0][1].map((f: { name: string }) => f.name)).toEqual(["cover.png", "photo.png"]);
  expect(service.request.mock.calls[0][3].message.attachments).toEqual([{ ...upload, is_thumbnail: true }, photo]);
});

test("lost file permission during conversion prevents the native upload", async () => {
  const file = pending("cover.png");
  const submission = submitPost(forum, draft, [file], () => true);
  emit("GUILD_ROLE_UPDATE", { guild_id: forum.guild_id, role: { id: forum.guild_id, permissions: String(write) } });
  await expect(submission).rejects.toThrow(/attach files/i);
  expect(service.uploadAttachments).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["reauth", "closed", "incomplete", "tags changed"])("does not publish after %s during upload", async (loss) => {
  let active = true;
  service.uploadAttachments.mockImplementationOnce(() => {
    if (loss === "reauth") emit("AUTH_SESSION_CHANGE", {});
    if (loss === "closed") active = false;
    if (loss === "tags changed") emit("CHANNEL_UPDATE", { ...forum, flags: 16 });
    return loss === "incomplete" ? [] : [upload];
  });
  await expect(submitPost(forum, draft, [pending("cover.png")], () => active)).rejects.toThrow();
  expect(service.uploadAttachments).toHaveBeenCalledOnce();
  expect(service.request).not.toHaveBeenCalled();
});
test("a silent media starter puts uploads and a single live sticker in the nested message", async () => {
  ready({ ...media, default_auto_archive_duration: 60 });
  const [sticker] = getStickers(forum.guild_id);
  const attachments = [{ ...upload, is_thumbnail: true }];
  await createForumPost(media, { ...draft, name: " Garden ", content: " @silent  Tulips  ", sticker, attachments });
  expect(service.request.mock.calls).toStrictEqual([["POST", "/channels/110/threads", { use_nested_fields: ["true"] }, {
    name: "Garden", auto_archive_duration: 60, applied_tags: [],
    message: { content: "Tulips", sticker_ids: [sticker.id], flags: MessageFlags.SUPPRESS_NOTIFICATIONS, attachments },
  }]]);
  expect(getChannel(created.id)).toMatchObject(created);
});

test("a sticker can stand alone but a stale or copied sticker cannot authorize a post", async () => {
  const [sticker] = getStickers(forum.guild_id);
  const post = { ...draft, content: "", sticker };
  await expect(createForumPost(forum, { ...post, sticker: { ...sticker } })).rejects.toThrow(/stickers/i);
  await createForumPost(forum, post);
  expect(service.request.mock.calls[0][3].message).toStrictEqual({ content: "", sticker_ids: [sticker.id] });
  emit("GUILD_STICKERS_UPDATE", { guild_id: forum.guild_id, stickers: [] });
  await expect(createForumPost(forum, post)).rejects.toThrow(/stickers/i);
  expect(service.request).toHaveBeenCalledOnce();
});

test("pending count overrides old uploads and blocks reading before an unauthorized or oversized upload", () => {
  const post = { ...draft, content: "@silent", attachments: [upload] };
  expect(() => assertForumPost(forum, post, 0)).toThrow(/message is required/i);
  expect(() => assertForumPost(forum, post, 11)).toThrow(/10/);
  ready(forum, write);
  expect(() => assertForumPost(forum, draft, 1)).toThrow(/attach files/i);
});

test("empty and overlong starters, wrong parents and incompatible covers never reach the bridge", async () => {
  const cover = { ...upload, is_thumbnail: true };
  for (const change of [{ name: "  " }, { name: "x".repeat(101) }, { content: "@silent  " }, { content: "x".repeat(2001) },
    { attachments: [cover] }]) await expect(createForumPost(forum, { ...draft, ...change })).rejects.toThrow();
  await expect(createForumPost({ ...forum, guild_id: "200" }, draft)).rejects.toThrow();
  await expect(createForumPost(media, draft)).rejects.toThrow();
  ready(media);
  for (const attachments of [[{ ...cover, is_spoiler: true }], [{ ...cover, filename: "SPOILER_cover.png" }],
    [{ ...cover, original_content_type: "video/mp4" }], [{ ...upload, id: "1", uploaded_filename: "uploads/art.png" }, cover]]) {
    await expect(createForumPost(media, { ...draft, attachments })).rejects.toThrow(/upload/i);
  }
  expect(service.request).not.toHaveBeenCalled();
});

test("role preview and missing membership block even an otherwise permitted member", async () => {
  useRolePreviewStore.setState({ byGuild: new Map([[forum.guild_id, { userId: user.id, roleIds: [] }]]) });
  await expect(createForumPost(forum, draft)).rejects.toThrow(/permission/i);
  ready();
  emit("GUILD_MEMBER_REMOVE", { guild_id: forum.guild_id, user });
  await expect(createForumPost(forum, draft)).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["scope", "permission"])("MFA retry rechecks %s before replaying the upload", async (loss) => {
  let active = true;
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce((_challenge, verify) => {
    if (loss === "scope") active = false;
    else emit("GUILD_ROLE_UPDATE", { guild_id: forum.guild_id, role: { id: forum.guild_id, permissions: String(write) } });
    return verify({ ticket: "fixture", mfa_type: "totp", data: "" });
  });
  await expect(createForumPost(forum, { ...draft, attachments: [upload] }, () => active)).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(getChannel(created.id)).toBeUndefined();
});

test.each(["session", "access", "deletion"])("an accepted REST response cannot undo a newer %s change", async (loss) => {
  const pending = createForumPost(forum, draft);
  if (loss === "session") emit("AUTH_SESSION_CHANGE", {});
  else if (loss === "access") emit("GUILD_UPDATE", { id: forum.guild_id, geo_restricted: true });
  else emit("THREAD_DELETE", created);
  await expect(pending).rejects.toThrow();
  expect(getChannel(created.id)).toBeUndefined();
});

test("a gateway post survives its older response even if the form closed and a tag became mandatory", async () => {
  let active = true;
  const pending = createForumPost(forum, draft, () => active);
  active = false;
  emit("CHANNEL_UPDATE", { id: forum.id, flags: 16 });
  emit("THREAD_CREATE", { ...created, name: "Renamed" });
  expect((await pending).name).toBe("Renamed");
  expect(getChannel(created.id)?.name).toBe("Renamed");
});

test("wrong response type, destination, id and owner cannot overwrite the channel index", async () => {
  for (const patch of [{ id: "not-an-id" }, { id: forum.id }, { guild_id: "200" }, { parent_id: "111" },
    { type: ChannelType.PRIVATE_THREAD }, { owner_id: "2" }]) {
    service.request.mockResolvedValueOnce({ status: 201, body: { ...created, ...patch } });
    await expect(createForumPost(forum, draft)).rejects.toThrow();
  }
  expect(getChannel(created.id)).toBeUndefined();
  expect(getChannel(forum.id)).toMatchObject(forum);
});

test("thread creation uses the parent delay, not the reply delay, and honours live bypass permissions", async () => {
  vi.useFakeTimers();
  ready({ ...forum, rate_limit_per_user: 5, default_thread_rate_limit_per_user: 30 });
  await createForumPost(forum, draft);
  await expect(createForumPost(forum, draft)).rejects.toThrow(/rate limited/i);
  vi.advanceTimersByTime(5100);
  service.request.mockResolvedValueOnce({ status: 429, body: { code: 20016, retry_after: 2 } });
  await expect(createForumPost(forum, draft)).rejects.toMatchObject({ status: 429 });
  expect(() => assertForumPost(forum, draft)).toThrow(/rate limited/i);
  emit("GUILD_ROLE_UPDATE", { guild_id: forum.guild_id, role: { id: forum.guild_id, permissions: String(write | P.BYPASS_SLOWMODE) } });
  service.request.mockResolvedValueOnce({ status: 201, body: { ...created, id: "121" } });
  expect((await createForumPost(forum, draft)).id).toBe("121");
  expect(service.request).toHaveBeenCalledTimes(3);
});
