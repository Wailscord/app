import { t } from "@/i18n";
import type { ClipDraft, ClipSubmission } from "@/platform/types";
import { can, getChannel, getCurrentUser, getGuild, getMessage, isThread } from "@/stores";
import { canReadHistory } from "@/stores/channelAccess";
import { DiscordAPIError, messageContent, outgoingMessageFlags, sendClipDraft } from "@/stores/actions/messages";
import { scheduleClips } from "@/stores/actions/scheduledMessages";
import { Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { fileLimitMB, fileSelectionError } from "@/views/forum/files";
import type { PendingReply } from "@/views/uiState";
import { markClipsPosted } from "@/views/clips/library";
import { clipDraftIssue } from "./clipDraft";
import { useComposerStore, type PendingClip, type PendingUpload, type TrayUpload } from "./store";
import { withAttachmentInput } from "./fileTransfer";
import { beginTrayTransfer } from "./transferProgress";

interface Selection { content: string; tts?: boolean; timestamp?: string; reply?: PendingReply; stickers?: string[] }

const attempts = new WeakMap<TrayUpload[], Selection & { nonce: string; flags: number }>();
function retryNonce(uploads: TrayUpload[], selection: Selection, flags: number) {
  const last = attempts.get(uploads);
  if (last && last.content === selection.content && last.reply === selection.reply && last.tts === selection.tts &&
      last.timestamp === selection.timestamp && last.stickers?.[0] === selection.stickers?.[0] && last.flags === flags) return last.nonce;
  const nonce = createNonce();
  attempts.set(uploads, { ...selection, nonce, flags });
  return nonce;
}

function blocked(id: string, uploads: TrayUpload[], first: PendingClip, { reply, tts }: Selection) {
  const issue = clipDraftIssue(id, uploads, first.owner);
  if (issue) return issue;
  const channel = getChannel(id);
  if (!channel || (isThread(channel) && !can(Permissions.SEND_MESSAGES_IN_THREADS, channel)) ||
    (tts && (!channel.guild_id || !can(Permissions.SEND_TTS_MESSAGES, channel)))) return t("IYKTTc");
  if (reply && (!canReadHistory(channel) || getMessage(id, reply.messageId)?.author.id !== reply.author.id)) return t("FpeuT5");
  const limit = fileLimitMB(getCurrentUser()?.premium_type, getGuild(channel.guild_id));
  return fileSelectionError(uploads.map(item => item.clip ?? item.file), 0, limit);
}

function prepare(uploads: TrayUpload[], { reply, tts, timestamp, stickers }: Selection) {
  const ordinary: PendingUpload[] = [];
  const draft: Omit<ClipDraft, "files"> = { slots: [], reply_id: reply?.messageId, mention_reply: reply?.mention,
    tts, scheduled_timestamp: timestamp, sticker_ids: stickers };
  const clips: ClipSubmission["local_clips"] = [];
  for (const [index, item] of uploads.entries()) {
    if (item.clip) {
      clips.push({ id: item.clip.id, title: item.filename, revision: item.clip.revision ?? 0 });
      draft.slots.push({ index, spoiler: item.spoiler });
    } else ordinary.push(item);
  }
  return { clips, draft, ordinary };
}

export async function deliverClipDraft(id: string, uploads: TrayUpload[], selection: Selection, unchanged: () => boolean) {
  const first = uploads.find((item): item is PendingClip => !!item.clip);
  if (!first) return false;
  const { owner, audience } = first;
  const tray = useComposerStore.getState();
  const denied = () => blocked(id, uploads, first, selection);
  const issue = denied();
  if (issue) {
    tray.setUploadIssue(id, { message: issue, retry: false });
    return false;
  }
  const job = { files: uploads };
  const { clips, draft, ordinary } = prepare(uploads, selection);
  useComposerStore.setState({ uploading: { ...tray.uploading, [id]: job }, uploadIssues: { ...tray.uploadIssues, [id]: undefined } });
  const progress = beginTrayTransfer(id, ordinary.reduce((total, item) => total + item.file.size, 0));
  const signal = AbortSignal.any([owner.signal, progress.signal]);
  const current = () => !signal.aborted && useComposerStore.getState().uploading[id] === job;
  const check = () => {
    if (!current() || !unchanged() || denied()) throw new Error(t("AUIsQU"));
  };
  try {
    return await withAttachmentInput(id, ordinary, { check, signal, advance: progress.advance }, async (files, input, active) => {
      const parsed = messageContent(selection.content);
      const flags = outgoingMessageFlags(id, parsed.flags);
      const body: ClipSubmission = { local_clips: clips, clip_draft: { ...draft, files, input },
        content: parsed.content, flags, nonce: retryNonce(uploads, selection, flags),
        account_id: owner.account, session_id: owner.session, clip_audience: audience };
      if (selection.timestamp) await scheduleClips(id, body, active);
      else if (!await sendClipDraft(id, body, () => current() && !denied(), active)) throw new Error(t("AUIsQU"));
      else markClipsPosted(owner.account, clips.map((clip) => clip.id));
      return current();
    });
  } catch (error) {
    if (!current() || !unchanged()) return false;
    if (selection.timestamp && error instanceof Error && error.cause instanceof DiscordAPIError && error.cause.code === 640003) throw error;
    const problem = denied();
    tray.setUploadIssue(id, { message: problem ?? t("AUIsQU"), retry: !problem });
    return false;
  } finally {
    progress.finish();
  }
}
