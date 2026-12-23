import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit, getDraft, setDraft } from "@/stores";
import { murmurhash3 } from "@/utils/murmurhash";
import { useAudio } from "@/views/audio/media";
import { startRecording, type VoiceRecording } from "@/views/audio/recording";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useUIState } from "@/views/uiState";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { Permissions as P } from "@/utils/permissions";
import { discardVoice, finishVoice, leaveVoiceEditor, requestVoice, useVoiceDraft } from "./voiceDraft";

const io = vi.hoisted(() => ({ sendMessage: vi.fn(), uploadAttachments: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: io, isMock: false, proxied: (s: string) => s,
  AppService: { setLocation: vi.fn(), setBadge: vi.fn(), notify: vi.fn() } }));
vi.mock("@/views/audio/recording", () => ({ startRecording: vi.fn() }));
vi.mock("@/extensions/registry", async importOriginal => ({ ...await importOriginal<object>(), showToast: vi.fn() }));

const user = { id: "1", username: "local", global_name: null, discriminator: "0", avatar: null };
const other = { ...user, id: "7", username: "other" };
const dm: Channel = { id: "101", type: ChannelType.DM, recipient_ids: [other.id] };
const group: Channel = { id: "102", type: ChannelType.GROUP_DM, recipient_ids: ["7", "8"] };
const room: Channel = { id: "103", type: ChannelType.GUILD_TEXT, guild_id: "100" };
const permissions = P.SEND_VOICE_MESSAGES | P.ATTACH_FILES | P.VIEW_CHANNEL | P.SEND_MESSAGES;
const role = { id: "100", permissions: String(permissions) };
const note: VoiceRecording = { file: new File(["audio"], "sample.ogg", { type: "audio/ogg" }), duration_secs: 1.5, waveform: "AQID" };
const slot = { id: "0", filename: note.file.name, uploaded_filename: "slot/sample.ogg", original_content_type: note.file.type };
const success = { status: 200, body: { id: "201", channel_id: dm.id, author: user, content: "", mentions: [] } };
const current = () => useVoiceDraft.getState().draft;
const stop = vi.fn();
const capture = vi.mocked(startRecording);
const startup = () => capture.mock.calls[0];

function ready(active = 1) {
  emit("READY", { user, session_id: "test", users: [other, { ...other, id: "8" }], private_channels: [dm, group],
    guilds: [{ id: "100", channels: [room], roles: [role], members: [{ user, roles: [] }] }],
    apex_experiments: { assignments: { 1: { 1: { assignments: [[murmurhash3("2026-09-desktop-voice-message-recording"), active]] } } } } });
}

beforeEach(() => {
  vi.useFakeTimers();
  ready();
  capture.mockResolvedValue(stop);
  io.uploadAttachments.mockResolvedValue([slot]);
  io.sendMessage.mockResolvedValue(success);
});
afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState({ replies: {} });
  useStreamerMode.setState({ enabled: false });
  useAudio.setState({ muted: false, deafened: false });
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function expectPhase(phase: string) {
  const draft = current();
  if (draft?.phase !== phase) throw Error(`Expected ${phase}, got ${draft?.phase}`);
  return draft;
}
async function record(channel = dm) {
  requestVoice(channel);
  await Promise.resolve();
  return expectPhase("recording");
}

async function preview(channel = dm) {
  finishVoice(await record(channel));
  expectPhase("finalizing");
  startup()[1](note);
  return expectPhase("recorded");
}

test("stop on navigation retains exactly one review; a discard is not permission to record", async () => {
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const draft = await record();
  setDraft(dm.id, "keep this");
  leaveVoiceEditor(dm.id);
  expect(stop).toHaveBeenCalledOnce();
  requestVoice(group);
  expect(capture).toHaveBeenCalledOnce();
  startup()[1](note);
  const review = expectPhase("recorded");
  expect(requestVoice(group)).toBe(draft.session.nonce);
  expect(requestVoice(dm)).toBeUndefined();
  expect(capture).toHaveBeenCalledOnce();
  discardVoice(review);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^blob:/));
  expect(current()).toBeUndefined();
  expect(getDraft(dm.id)).toBe("keep this");
  const next = await record(group);
  discardVoice(review);
  startup()[1](note);
  expect(current()).toBe(next);
  expect(io.uploadAttachments).not.toHaveBeenCalled();
});

test.each(["10 second limit", "leave", "logout", "mute"])("%s retires a delayed permission request before it can record", async cause => {
  requestVoice(dm);
  const [signal, finish] = startup();
  if (cause === "leave") leaveVoiceEditor(dm.id);
  else if (cause === "logout") emit("LOGOUT", null);
  else if (cause === "mute") useAudio.setState({ muted: true });
  else vi.advanceTimersByTime(10_000);
  await Promise.resolve();
  expect(signal.aborted).toBe(true);
  finish(note);
  expect(current()).toBeUndefined();
  expect(io.uploadAttachments).not.toHaveBeenCalled();
});

test("the final encoder delivery expires after two minutes, even for an explicit send", async () => {
  const draft = await record();
  finishVoice(draft, true);
  startup()[3]?.();
  vi.advanceTimersByTime(120_000);
  startup()[1](note);
  expect(current()).toBeUndefined();
  expect(io.uploadAttachments).not.toHaveBeenCalled();
});

test.each(["block", "auth", "account", "disconnect", "tier", "streamer", "audience", "guild", "role", "preview"])("%s revokes retained audio and its object URL", async cause => {
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const retained = await preview(["role", "guild", "preview"].includes(cause) ? room : group);
  switch (cause) {
    case "account": ready(); break;
    case "tier": ready(0); break;
    case "auth": emit("AUTH_SESSION_CHANGE", {}); break;
    case "disconnect": emit("CONNECTION_CLOSED", {}); break;
    case "block": emit("RELATIONSHIP_ADD", { type: 2, id: "7", user: other }); break;
    case "streamer": useStreamerMode.setState({ enabled: true, hidePersonalInformation: true }); break;
    case "audience": emit("CHANNEL_UPDATE", { ...group, recipient_ids: ["7", "9"] }); break;
    case "guild": emit("GUILD_DELETE", { id: "100" }); break;
    case "role": emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { ...role, permissions: String(permissions ^ P.SEND_VOICE_MESSAGES) } }); break;
    case "preview": useRolePreviewStore.setState({ byGuild: new Map([["100", { userId: user.id, roleIds: [] }]]) }); break;
  }
  expect(current()).toBeUndefined();
  expect(revoke).toHaveBeenCalledOnce();
  finishVoice(retained, true);
  expect(io.uploadAttachments).not.toHaveBeenCalled();
});

test.each([true, false])("never uploads a sub-half-second message (send during capture: %s)", async send => {
  finishVoice(await record(), send);
  startup()[1]({ ...note, duration_secs: 0.499 });
  if (!send) finishVoice(expectPhase("recorded"), true);
  expect(current()).toBeUndefined();
  expect(io.uploadAttachments).not.toHaveBeenCalled();
});

test("send while recording waits for the encoder and cancels automatic delivery when the reply changes", async () => {
  finishVoice(await record(), true);
  useUIState.getState().setReply(dm.id, { messageId: "77", author: other, mention: true });
  startup()[1](note);
  await vi.advanceTimersByTimeAsync(1);
  expectPhase("recorded");
  expect(io.uploadAttachments).not.toHaveBeenCalled();
});

test("direct send at the minimum duration and a failed send retry use one review and the same nonce", async () => {
  const draft = await record();
  io.sendMessage.mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  finishVoice(draft, true);
  finishVoice(draft, true);
  expect(stop).toHaveBeenCalledOnce();
  expect(io.uploadAttachments).not.toHaveBeenCalled();
  startup()[1]({ ...note, duration_secs: 0.5 });
  await vi.advanceTimersByTimeAsync(1);
  const retained = expectPhase("recorded");
  finishVoice(retained, true);
  finishVoice(retained, true);
  await vi.advanceTimersByTimeAsync(1);
  expect(current()).toBeUndefined();
  expect(io.sendMessage.mock.calls.map(([, body]) => body.nonce)).toEqual([draft.session.nonce, draft.session.nonce]);
  expect(io.sendMessage.mock.calls[1][1].attachments[0].duration_secs).toBe(0.5);
});

test("without the recording assignment or while locally muted no microphone is requested", () => {
  ready(0);
  requestVoice(dm);
  ready();
  useAudio.setState({ muted: true });
  requestVoice(dm);
  expect(capture).not.toHaveBeenCalled();
});
