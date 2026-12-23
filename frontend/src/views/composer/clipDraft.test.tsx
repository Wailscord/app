import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { appCall } from "@/platform/mock/app";
import { previewMessage } from "@/platform/mock/discord";
import { ME, U } from "@/platform/mock/fixtures/users";
import { SESSION_ID } from "@/platform/mock/session";
import * as mock from "@/platform/mock/state";
import type { ClipSubmission } from "@/platform/types";
import { emit, getDraft, getMessages, setDraft } from "@/stores";
import { setDraftTime, useScheduledMessages } from "@/stores/scheduledMessages";
import { Permissions } from "@/utils/permissions";
import { clipSession, saveClipEdit, toggleClipFavorite, useClipLibrary } from "@/views/clips/library";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { useUIState } from "@/views/uiState";
import { clipTarget, stageClips } from "./clipDraft";
import { useComposerStore } from "./store";
import { submitDraft } from "./submit";

const service = vi.hoisted(() => ({ localClips: vi.fn(), editLocalClip: vi.fn(), sendClips: vi.fn(), sendMessage: vi.fn(), uploadAttachments: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url,
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() } }));

const tray = useComposerStore.getState;
const queue = useScheduledMessages.getState;
const group: Channel = { id: "301", type: ChannelType.GROUP_DM, recipients: [U.nova], name: "Friends" };
const server: Channel = { id: "101", type: ChannelType.GUILD_TEXT, guild_id: "100", name: "play" };
const first = { id: "first", title: "First try", size: 12, createdAt: 1740000000000, durationMs: 1200, revision: 1 };
const second = { ...first, id: "second", title: "Round two" };
const file = new File(["notes"], "notes.txt", { type: "text/plain" });
const reply = { author: U.nova, messageId: "77", mention: false };
const post = (id: string, input: ClipSubmission) => appCall("SendClips", [id, input]);

function destination(channel = group) {
  const owner = clipSession();
  assert(owner);
  return clipTarget(channel, owner);
}

beforeEach(async () => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  state.clips = { location: { folder: "/clips", chosen: false, missing: false }, media: new Map(), uploads: new Map(), files: new Map([first, second].map(clip => [clip.id,
    { clip, data: btoa("reviewed"), source: { data: btoa("private original"), durationMs: 2000, edits: "private edits" } }])) };
  for (const channel of [group, server]) state.channels.set(channel.id, channel);
  const original = { ...previewMessage(group.id, { content: "Watch this" }, reply.messageId), author: U.nova };
  state.messages.set(group.id, [original]);
  service.localClips.mockResolvedValue([first, second]);
  service.sendClips.mockImplementation(post);
  emit("READY", { user: ME, users: [U.nova], session_id: SESSION_ID, auth_session_id_hash: "identity", private_channels: [group],
    guilds: [{ id: "100", name: "Server", channels: [server], roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL |
      Permissions.ATTACH_FILES | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES | Permissions.SEND_TTS_MESSAGES) }] }] });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: group.id, messages: [original], kind: "initial", limit: 50 });
  let reload: (() => Promise<void>) | undefined;
  function Picker() { reload = useClipLibrary().reload; return null; }
  renderToStaticMarkup(<Picker />);
  assert(reload);
  await reload();
});

afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState({ replies: {} });
  setStreamerMode({ enabled: false });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("mixed drafts stage without sending, retain spoilers through edits, and deliver one ordered reply", async () => {
  const { id } = group;
  const target = destination();
  setDraft(id, "@silent finish");
  useUIState.getState().setReply(id, reply);
  expect(stageClips(target, [first])).toBeUndefined();
  tray().addUploads(id, [file]);
  expect(stageClips(target, [second])).toBeUndefined();
  const staged = tray().uploads[id]?.[0];
  assert(staged?.clip);
  tray().updateUpload(id, staged.id, { spoiler: true });
  const reviewed = tray().uploads[id]?.[0];
  assert(reviewed?.clip);
  const next = { ...first, title: "Better cut", revision: 2 };
  service.editLocalClip.mockResolvedValue(next);
  const edited = await saveClipEdit(first, { title: next.title }, target.owner.signal);
  const entry = mock.mockState().clips?.files.get(first.id);
  assert(entry);
  entry.clip = next;
  expect(stageClips(target, [edited], reviewed)).toBeUndefined();
  toggleClipFavorite([second]);
  expect(service.sendClips).not.toHaveBeenCalled();
  expect(getDraft(id)).toBe("@silent finish");
  await submitDraft(group);
  expect(service.sendClips).toHaveBeenCalledTimes(1);
  const input = service.sendClips.mock.calls[0][1];
  expect(input).toMatchObject({ content: "finish", flags: 4096, local_clips: [{ id: first.id, revision: 2 }, { id: second.id, revision: 1 }],
    clip_draft: { reply_id: "77", mention_reply: false, slots: [{ index: 0, spoiler: true }, { index: 2, spoiler: false }],
      files: [{ name: file.name, data: btoa("notes") }] } });
  expect(JSON.stringify(input)).not.toContain(btoa("reviewed"));
  expect(JSON.stringify(input)).not.toContain(btoa("private original"));
  const sent = mock.mockState().messages.get(id)?.at(-1);
  expect(sent).toMatchObject({ content: "finish", mentions: [], message_reference: { message_id: "77" },
    attachments: [{ title: next.title, flags: 1, filename: expect.stringMatching(/^SPOILER_/) }, { filename: file.name }, { title: second.title }] });
  expect(getMessages(id).some(message => message.pendingSend)).toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.uploadAttachments).not.toHaveBeenCalled();
  expect(tray().uploads[id]).toBeUndefined();
  expect(getDraft(id)).toBe("");
  expect(useUIState.getState().replies[id]).toBeUndefined();
});

test("stale revisions never silently replace reviewed media, and rejected batches preserve the entire tray", async () => {
  const target = destination();
  expect(stageClips(target, [first, first])).toBeTruthy();
  expect(tray().uploads[group.id]).toBeUndefined();
  tray().addUploads(group.id, Array(9).fill(file));
  const original = tray().uploads[group.id];
  expect(stageClips(target, [first, second])).toContain("10 files");
  expect(tray().uploads[group.id]).toBe(original);
  expect(stageClips(target, [first])).toBeUndefined();
  service.editLocalClip.mockResolvedValue({ ...first, title: "Different", revision: 2 });
  await saveClipEdit(first, { title: "Different" }, target.owner.signal);
  await submitDraft(group);
  expect(service.sendClips).not.toHaveBeenCalled();
  expect(service.uploadAttachments).not.toHaveBeenCalled();
  expect(tray().uploads[group.id]?.at(-1)?.clip?.revision).toBe(1);
  expect(tray().uploadIssues[group.id]?.retry).toBe(false);
});

test("replacing the audience or revoking Attach Files blocks an open picker and its pending submission", async () => {
  const g = destination(), s = destination(server);
  expect(stageClips(g, [first])).toBeUndefined();
  expect(stageClips(s, [first])).toBeUndefined();
  emit("CHANNEL_UPDATE", { ...group, recipients: [U.nova, U.ada] });
  emit("CHANNEL_UPDATE", { ...server, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.ATTACH_FILES) }] });
  for (const target of [g, s]) expect(stageClips(target, [second])).toBeTruthy();
  await submitDraft(group);
  await submitDraft(server);
  expect(service.sendClips).not.toHaveBeenCalled();
  expect(tray().uploadIssues[group.id]?.retry).toBe(false);
  expect(tray().uploadIssues[server.id]?.retry).toBe(false);
});

test.each(["streamer", "auth", "disconnect", "downgrade"])("%s retires in-flight recordings without discarding ordinary attachments", async reason => {
  tray().addUploads(group.id, [file]);
  const target = destination();
  expect(stageClips(target, [first])).toBeUndefined();
  const pending = submitDraft(group);
  if (reason === "streamer") setStreamerMode({ enabled: true, hidePersonalInformation: true });
  else if (reason === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
  else if (reason === "disconnect") emit("CONNECTION_CLOSED", null);
  else emit("USER_UPDATE", { id: ME.id, premium_type: 1 });
  await pending;
  expect(stageClips(target, [second])).toBeTruthy();
  expect(service.sendClips).not.toHaveBeenCalled();
  expect(tray().uploads[group.id]?.map(item => item.file)).toEqual([file]);
  expect(tray().uploading[group.id]).toBeUndefined();
});

test.each(["text", "reply", "remove"])("a %s change during file preparation cannot send a superseded selection", async change => {
  const { id } = group;
  setDraft(id, "before");
  tray().addUploads(id, [file]);
  expect(stageClips(destination(), [first])).toBeUndefined();
  const selected = tray().uploads[id]?.[1];
  assert(selected);
  const pending = submitDraft(group);
  if (change === "text") setDraft(id, "after");
  else if (change === "reply") useUIState.getState().setReply(id, reply);
  else tray().removeUpload(id, selected.id);
  expect(await pending).toBe(false);
  expect(service.sendClips).not.toHaveBeenCalled();
  expect(tray().uploads[id]?.[0].file).toBe(file);
  expect(getDraft(id)).toBe(change === "text" ? "after" : "before");
  expect(tray().uploading[id]).toBeUndefined();
});

test("failed sends retry only the same review, preserve replacements, and never leak a native error", async () => {
  const { id } = group;
  setDraft(id, "original");
  expect(stageClips(destination(), [first])).toBeUndefined();
  const files = tray().uploads[id];
  service.sendClips.mockRejectedValueOnce(new Error("private path")).mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  await Promise.all([submitDraft(group), submitDraft(group)]);
  expect(tray().uploadIssues[id]?.retry).toBe(true);
  expect(tray().uploadIssues[id]?.message).not.toContain("private");
  expect(tray().uploads[id]).toBe(files);
  await submitDraft(group);
  expect(getDraft(id)).toBe("original");
  setDraft(id, "changed");
  service.sendClips.mockImplementationOnce((channel, input) => {
    tray().addUploads(id, [file]);
    setDraft(id, "unrelated");
    return post(channel, input);
  });
  await submitDraft(group);
  const nonces = service.sendClips.mock.calls.map(call => call[1].nonce);
  expect(nonces).toHaveLength(3);
  expect(nonces[0]).toBe(nonces[1]);
  expect(nonces[0]).not.toBe(nonces[2]);
  expect(tray().uploads[id]?.map(item => item.file)).toEqual([file]);
  expect(getDraft(id)).toBe("unrelated");
});

test("scheduling never posts immediately or exposes local submission data, and a wrong receipt leaves the draft intact", async () => {
  const { id } = group;
  const stamp = new Date(Date.now() + 3600000).toISOString();
  setDraftTime(id, stamp);
  setDraft(id, "@silent");
  expect(stageClips(destination(), [second])).toBeUndefined();
  const wrong = new Date(Date.parse(stamp) + 60000).toISOString();
  service.sendClips.mockResolvedValueOnce({ status: 200, body: { user_id: ME.id, scheduled_message_id: "123", send_at_timestamp: wrong, create_args: { channel_id: id } } });
  expect(await submitDraft(group)).toBe(false);
  expect(queue().records.size).toBe(0);
  expect(queue().drafts.get(id)).toBe(stamp);
  expect(tray().uploads[id]?.[0].clip?.id).toBe(second.id);
  expect(await submitDraft(group)).toBe(stamp);
  const [record] = queue().records.values();
  expect(record).toMatchObject({ user_id: ME.id, send_at_timestamp: stamp, create_args: { channel_id: id, flags: 4096, content: "" },
    message_preview: { attachments: [{ title: second.title }] } });
  expect(JSON.stringify(record)).not.toMatch(/clip_draft|clip_audience|local_clips|private edits/);
  expect(queue().drafts.has(id)).toBe(false);
  expect(mock.mockState().messages.get(id)?.map(m => m.id)).toEqual([reply.messageId]);
  expect(service.sendMessage).not.toHaveBeenCalled();
});
