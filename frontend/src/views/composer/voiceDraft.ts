import { create } from "zustand";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { can, getChannel, getCurrentUserId, getUserExperimentBucket, isBlocked, isLurkingGuild, isPrivateChannel,
  useChannelStore, useExperimentStore, useGuildStore, useMemberStore, useRelationshipStore, useUserStore } from "@/stores";
import { stopTyping } from "@/stores/actions/misc";
import { subscribeAgreements } from "@/stores/channelAccess";
import { codedLinkSession } from "@/stores/codedLinks";
import { guildVerification } from "@/stores/guildVerification";
import { getRolePreview, useRolePreviewStore } from "@/stores/rolePreview";
import { useScheduledMessages } from "@/stores/scheduledMessages";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { inputChanged, useAudio } from "@/views/audio/media";
import { startRecording, type VoiceRecording } from "@/views/audio/recording";
import { canForwardTo } from "@/views/chat/message/forwarding";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useUIState, type PendingReply } from "@/views/uiState";
import { uploadAudience } from "./fileTransfer";
import { useComposerStore } from "./store";
import { sendRecording } from "./submit";

const assignment = murmurhash3("2026-09-desktop-voice-message-recording");
export const voiceRecordingEnabled = () => getUserExperimentBucket(assignment) === 1;
const grants = Permissions.SEND_VOICE_MESSAGES | Permissions.ATTACH_FILES | Permissions.SEND_MESSAGES;

interface Session {
  id: string;
  nonce: string;
  audience: ReturnType<typeof uploadAudience>;
  lifetime: AbortController;
  level: number;
}

type Phase = { phase: "requesting" } | { phase: "recording"; start: number; stop(): void } |
  { phase: "finalizing"; send?: { reply?: PendingReply } } |
  { phase: "recorded" | "sending"; note: VoiceRecording; url: string };
export type VoiceDraft = { session: Session } & Phase;

export const useVoiceDraft = create<{ draft?: VoiceDraft }>(() => ({}));
const current = () => useVoiceDraft.getState().draft;
function update(session: Session, phase: Phase) {
  useVoiceDraft.setState({ draft: { session, ...phase } });
}

export function discardVoice(draft: VoiceDraft) {
  if (current() !== draft) return;
  useVoiceDraft.setState({ draft: undefined });
  draft.session.lifetime.abort();
  if ("url" in draft) URL.revokeObjectURL(draft.url);
}

function authorized(session: Session) {
  const { id, audience } = session;
  const channel = getChannel(id);
  const scheduled = useScheduledMessages.getState();
  const composer = useComposerStore.getState();
  if (!channel || !getCurrentUserId() || !voiceRecordingEnabled() ||
    hidePersonalInformation(useStreamerMode.getState()) || channel.type !== audience.type || channel.guild_id !== audience.guildId ||
    scheduled.drafts.has(id) || scheduled.creating.has(id) || composer.uploads[id]?.length || composer.uploading[id] || !canForwardTo(channel)) return false;
  if (!isPrivateChannel(channel)) return !getRolePreview(channel.guild_id) && !isLurkingGuild(channel.guild_id) && !guildVerification(channel.guild_id) && can(grants, channel);
  const recipients = channel.recipient_ids ?? channel.recipients?.map(user => user.id);
  return !!recipients?.length && recipients.length === audience.recipientIds?.length &&
    recipients.every((member, i) => member === audience.recipientIds?.[i] && !isBlocked(member));
}

function validate() {
  const draft = current();
  if (draft && !authorized(draft.session)) discardVoice(draft);
}

export function leaveVoiceEditor(id: string, hidden = false) {
  const draft = current();
  if (draft?.session.id !== id) return;
  if (draft.phase === "requesting") discardVoice(draft);
  else if (draft.phase === "recording") {
    finishVoice(draft);
    showToast(t(hidden ? "JM7Y2D" : "UM2R7g"));
  }
}

function watch(session: Session) {
  const { signal } = session.lifetime;
  const retire = () => {
    const draft = current();
    if (draft?.session === session) discardVoice(draft);
  };
  const off = [useChannelStore, useGuildStore, useMemberStore, useUserStore, useRelationshipStore, useRolePreviewStore,
    useExperimentStore, useStreamerMode, useScheduledMessages, useComposerStore].map(store => store.subscribe(validate));
  off.push(subscribeAgreements(validate), useAudio.subscribe((next, prev) => {
    if (next.muted || next.deafened || inputChanged(next, prev)) leaveVoiceEditor(session.id);
  }));
  codedLinkSession().addEventListener("abort", retire, { signal });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.hidden) leaveVoiceEditor(session.id, true); }, { signal });
    window.addEventListener("pagehide", retire, { signal });
  }
  signal.addEventListener("abort", () => off.forEach(unsubscribe => unsubscribe()), { once: true });
}

function fail(session: Session, error: unknown) {
  const draft = current();
  if (draft?.session !== session) return;
  discardVoice(draft);
  const denied = error instanceof Error && error.name === "NotAllowedError";
  showToast(t(denied ? "xtLKAo" : draft.phase === "requesting" ? "H03AqF" : "GjXjfk"), { kind: "error" });
}

async function record(session: Session) {
  const { signal } = session.lifetime;
  let timeout = setTimeout(() => fail(session, null), 10_000);
  signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
  try {
    const stop = await startRecording(signal, result => {
      clearTimeout(timeout);
      if (signal.aborted) return;
      if (result instanceof Error) return fail(session, result);
      const draft = current();
      const send = draft?.phase === "finalizing" ? draft.send : undefined;
      const preview = { phase: "recorded", session, note: result, url: URL.createObjectURL(result.file) } as const;
      useVoiceDraft.setState({ draft: preview });
      if (send && send.reply === useUIState.getState().replies[session.id]) void deliver(preview);
    }, level => { session.level = level; }, () => {
      if (signal.aborted) return;
      if (current()?.phase === "recording") update(session, { phase: "finalizing" });
      timeout = setTimeout(() => fail(session, null), 120_000);
    });
    if (!signal.aborted && current()?.phase === "requesting") {
      clearTimeout(timeout);
      update(session, { phase: "recording", start: performance.now(), stop });
    }
  } catch (error) { fail(session, error); }
}

export function requestVoice(channel: Channel) {
  const session: Session = { id: channel.id, audience: uploadAudience(channel), lifetime: new AbortController(), nonce: createNonce(), level: 0 };
  if (!authorized(session) || globalThis.document?.hidden) return;
  const draft = current();
  if (draft) {
    if (draft.session.id === channel.id) return;
    if (draft.phase === "recorded") return draft.session.nonce;
    leaveVoiceEditor(draft.session.id);
    return;
  }
  const audio = useAudio.getState();
  if (audio.muted || audio.deafened) {
    showToast(t("njHHLb"));
    return;
  }
  stopTyping(channel.id);
  update(session, { phase: "requesting" });
  watch(session);
  void record(session);
}

async function deliver(draft: VoiceDraft) {
  if (current() !== draft || draft.phase !== "recorded") return;
  const { session, note } = draft;
  if (note.duration_secs < 0.5 || !authorized(session)) return discardVoice(draft);
  const sending = { ...draft, phase: "sending" } as const;
  useVoiceDraft.setState({ draft: sending });
  try {
    await sendRecording(session.id, note, session.nonce, session.lifetime.signal);
    discardVoice(sending);
  } catch {
    if (current() !== sending) return;
    useVoiceDraft.setState({ draft });
    showToast(t("GjXjfk"), { kind: "error" });
  }
}

export function finishVoice(draft: VoiceDraft, send = false) {
  if (current() !== draft) return;
  if (draft.phase === "recording") {
    const { session } = draft;
    update(session, { phase: "finalizing", send: send ? { reply: useUIState.getState().replies[session.id] } : undefined });
    draft.stop();
  } else if (send) void deliver(draft);
}
