import type { Channel, Emoji, StickerItem } from "@/discord/types";
import { t } from "@/i18n";
import type { PostMessageInput, UploadedAttachment } from "@/platform/types";
import { UploadRefused } from "@/platform/uploadRefused";
import { can, getChannel, getChannelMessages, getCurrentUser, getCurrentUserId, getDraft, getGuild, isBlocked, isPrivateChannel, isThread, isUnavailable, setDraft } from "@/stores";
import type { VoiceRecording } from "@/views/audio/recording";
import { MessageFlags } from "@/views/chat/constants";
import { messageContent, sendMessage } from "@/stores/actions/messages";
import { createScheduledMessage } from "@/stores/actions/scheduledMessages";
import { scheduleError, scheduleRange, setDraftTime, useScheduledMessages } from "@/stores/scheduledMessages";
import { explainLockedEmoji } from "@/stores/sendFailures";
import { stopTyping } from "@/stores/actions/misc";
import { codedLinkSession } from "@/stores/codedLinks";
import { on } from "@/stores/dispatcher";
import { guildVerification } from "@/stores/guildVerification";
import { useDraftStore } from "@/stores/local";
import { canPostExpression, canSendSticker, stickerText } from "@/stores/stickerAccess";
import { reportGifSelection } from "@/views/expression/gifSource";
import { validGif } from "@/utils/gif";
import { Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { recordStickerUse } from "@/views/expression/pickerSettings";
import { fileLimitMB, fileProblem } from "@/views/forum/files";
import { useUIState, type PendingReply } from "@/views/uiState";
import { formatCommand, isTextCommand, requireBuiltin, typedBuiltin, type TextCommand } from "./autocomplete/builtins";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { draftAttachment, messageFile, outgoingContent } from "./content";
import { finishUpload, ordinaryFiles, trayBytes, useComposerStore, type PendingUpload, type TrayUpload } from "./store";
import { deliverClipDraft } from "./clipDelivery";
import { uploadFiles } from "./fileTransfer";
import { explainScheduleFailure } from "./scheduleErrors";
import { checkSend } from "./sendChecks";
import { openUploadError, uploadProblem } from "./uploadErrors";
import { beginTrayTransfer } from "./transferProgress";

export function uploadDenied(id: string, voice = false) {
  const channel = getChannel(id);
  if (!channel) return t("IYKTTc");
  if (isPrivateChannel(channel)) {
    const recipient = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
    return channel.type === 1 && recipient && isBlocked(recipient) ? t("9T6N5/") : null;
  }
  if (!channel.guild_id || isUnavailable(channel.guild_id) || guildVerification(channel.guild_id) ||
    !can(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES, channel)) return t("IYKTTc");
  if (isThread(channel) && !can(Permissions.SEND_MESSAGES_IN_THREADS, channel)) return t("IYKTTc");
  if (voice && !can(Permissions.SEND_VOICE_MESSAGES, channel)) return t("quj4DY");
  return can(Permissions.ATTACH_FILES, channel) ? null : t("SgmSo9");
}

export function draftFileAction(channel: Channel, source: "menu" | "limit") {
  const { id } = channel;
  const { drafts } = useDraftStore.getState();
  const value = drafts.get(id);
  if (!value || useComposerStore.getState().uploading[id]) return;
  return () => {
    const author = getCurrentUser(), store = useComposerStore.getState();
    if (!author || drafts !== useDraftStore.getState().drafts || drafts.get(id) !== value || store.uploading[id] ||
      useScheduledMessages.getState().creating.has(id)) return;
    const denied = uploadDenied(id);
    if (denied) return store.setUploadIssue(id, { message: denied, retry: false });
    const { file, caption } = source === "menu" ? draftAttachment(value) : { file: messageFile(value), caption: "" };
    if (!store.addUploads(id, [file], fileLimitMB(author.premium_type, getGuild(channel.guild_id)))) return;
    if (drafts !== useDraftStore.getState().drafts || drafts.get(id) !== value) return;
    setDraft(id, caption);
    if (!caption) stopTyping(id);
  };
}

export async function sendRecording(id: string, note: VoiceRecording, nonce: string, signal: AbortSignal) {
  const author = getCurrentUser();
  const { file, duration_secs, waveform } = note;
  const reply = useUIState.getState().replies[id];
  if (duration_secs < 0.5 || duration_secs > 1200) throw new Error(t("GjXjfk"));
  const check = () => {
    signal.throwIfAborted();
    if (!author || getCurrentUser()?.id !== author.id || useUIState.getState().replies[id] !== reply ||
      useScheduledMessages.getState().drafts.has(id)) throw new Error(t("IYKTTc"));
    const denied = uploadDenied(id, true);
    if (denied) throw new Error(denied);
  };
  const channel = getChannel(id);
  if (!channel) throw new Error(t("IYKTTc"));
  const [uploaded] = await uploadFiles(channel, [{ file }], "voice", { signal, check });
  check();
  const sent = await sendMessage(id, "", {
    flags: MessageFlags.IS_VOICE_MESSAGE, nonce, optimistic: false,
    attachments: [{ ...uploaded, duration_secs, waveform }],
    messageReference: reply && { guild_id: channel.guild_id, channel_id: id, message_id: reply.messageId },
    allowedMentions: reply && !reply.mention ? { parse: ["users", "roles", "everyone"], replied_user: false } : undefined,
  });
  if (!sent) throw new Error(t("GjXjfk"));
  if (reply && !signal.aborted && useUIState.getState().replies[id] === reply) useUIState.getState().setReply(id, undefined);
}

async function uploadDraft(channel: Channel, uploads: PendingUpload[], maxMB: number) {
  const { id } = channel;
  const store = useComposerStore.getState();
  const denied = uploadDenied(id);
  if (denied) return store.setUploadIssue(id, { message: denied, retry: false });
  const problem = fileProblem(uploads.map((u) => u.file), 0, maxMB);
  if (problem) return openUploadError(problem);
  const job = { files: uploads };
  const current = () => useComposerStore.getState().uploading[id] === job;
  const fail = (denied: string | null, error: unknown) => {
    if (!current()) return;
    const refused = denied ? undefined : uploadProblem(error instanceof UploadRefused ? error.code : undefined, maxMB);
    if (refused) {
      useComposerStore.setState((s) => ({ uploading: { ...s.uploading, [id]: undefined } }));
      return openUploadError(refused);
    }
    useComposerStore.setState((s) => ({
      uploading: { ...s.uploading, [id]: undefined },
      uploadIssues: { ...s.uploadIssues, [id]: { message: denied ?? t("AUIsQU"), retry: !denied } },
    }));
  };
  useComposerStore.setState({ uploading: { ...store.uploading, [id]: job }, uploadIssues: { ...store.uploadIssues, [id]: undefined } });
  const progress = beginTrayTransfer(id, trayBytes(uploads));
  try {
    return await uploadFiles(channel, uploads, "message", { ...progress, check() {
      if (!current() || uploadDenied(id)) throw new Error(t("IYKTTc"));
    } });
  } catch (error) {
    return fail(uploadDenied(id), error);
  } finally {
    progress.finish();
  }
}

export async function sendDroppedFiles(id: string, files: File[]) {
  const channel = getChannel(id), author = getCurrentUser();
  if (!channel || !author || !files.length || guildVerification(channel.guild_id)) return;
  const denied = uploadDenied(id);
  if (denied) throw new Error(denied);
  const maxMB = fileLimitMB(author.premium_type, getGuild(channel.guild_id));
  const problem = fileProblem(files, 0, maxMB);
  if (problem) return openUploadError(problem);
  const revision = authRevision;
  const check = () => {
    if (authRevision !== revision || getCurrentUserId() !== author.id || uploadDenied(id)) throw new Error(t("IYKTTc"));
  };
  if (!await checkSend(channel, "")) return;
  try {
    const attachments = await uploadFiles(channel, files.map((file) => ({ file })), "message", { check, signal: codedLinkSession() });
    check();
    await sendMessage(id, "", { attachments });
  } catch (error) {
    const refused = uploadProblem(error instanceof UploadRefused ? error.code : undefined, maxMB);
    if (!refused) throw error;
    openUploadError(refused);
  }
}

let authRevision = 0;
on("AUTH_SESSION_CHANGE", () => { authRevision++; });

export type Expression = { gif: string; selection?: { id: string; query: string } } | { sticker: StickerItem };
type DraftInput = Expression | { command: TextCommand; message: string };

interface PreparedDraft {
  content: string;
  sticker?: StickerItem;
  tts?: boolean;
  command?: TextCommand;
  locked?: Emoji[];
}

function stickerAsText(channel: Channel, draft: PreparedDraft, attached?: StickerItem): PreparedDraft {
  const { content, sticker = attached } = draft;
  const text = sticker && stickerText(channel.id, sticker);
  return text === undefined ? { ...draft, sticker } : { ...draft, content: content ? `${content} ${text}` : text, sticker: undefined };
}

function draftContent(channel: Channel, value: string, input?: DraftInput): PreparedDraft {
  const target = { channelId: channel.id };
  if (input && "gif" in input) return { content: input.gif };
  if (input && "sticker" in input) return { content: "", sticker: input.sticker };
  const draft = value.trim();
  const typed = input ? { name: input.command, argument: input.message } : typedBuiltin(draft);
  if (!typed) {
    if (draft.startsWith("@silent") && typedBuiltin(messageContent(draft).content)) throw new Error(t("exOQVY"));
    const locked: Emoji[] = [];
    return { content: outgoingContent(draft, channel.guild_id ?? null, target, { channel, locked: (emoji) => { locked.push(emoji); } }), locked };
  }
  if (!isTextCommand(typed.name)) throw new Error(t("exOQVY"));
  requireBuiltin(channel, typed.name);
  const argument = outgoingContent(typed.argument, channel.guild_id ?? null, target);
  return { content: formatCommand(typed.name, argument), tts: typed.name === "tts", command: typed.name };
}

async function scheduleMessage(id: string, timestamp: string, message: PostMessageInput, current: () => boolean) {
  try {
    await createScheduledMessage(id, timestamp, message);
  } catch (error) {
    if (current() && explainScheduleFailure(error)) return false;
    throw error;
  }
  return current();
}

function recordExpressionUse(sticker: StickerItem | undefined, gif: Extract<Expression, { gif: string }> | undefined) {
  if (sticker) recordStickerUse(sticker.id);
  if (!gif?.selection) return;
  void reportGifSelection(gif.selection.id, gif.selection.query).catch((err: unknown) => console.error("[gifs] select failed", err));
}

interface SubmittedDraft {
  text?: string;
  reply?: PendingReply;
  uploads?: TrayUpload[];
  sticker?: StickerItem;
}

function clearSubmitted(id: string, { text, reply, uploads, sticker }: SubmittedDraft) {
  if (uploads?.length) finishUpload(id, uploads);
  if (sticker && useComposerStore.getState().stickers[id] === sticker) useComposerStore.getState().attachSticker(id, undefined);
  if (reply && useUIState.getState().replies[id] === reply) useUIState.getState().setReply(id, undefined);
  if (text !== undefined && getDraft(id) === text) setDraft(id, "");
}

const isShown = (id: string, nonce: string) => getChannelMessages(id).messages.some((message) => message.nonce === nonce);

function exceedsLimit(id: string, content: string, maximum: number, command?: TextCommand) {
  if (content.length <= maximum) return false;
  if (command) throw new Error(t("ycEPx/", { maximum }));
  useComposerStore.getState().setUploadIssue(id, { message: t("l8rYLt"), retry: false });
  return true;
}

export async function submitDraft(channel: Channel, input?: DraftInput, onShown?: () => void) {
  const { id } = channel;
  const author = getCurrentUser();
  const store = useComposerStore.getState();
  const { drafts, creating } = useScheduledMessages.getState();
  if (!author || store.uploading[id] || creating.has(id) || guildVerification(channel.guild_id)) return false;
  const gif = input && "gif" in input ? input : undefined;
  if (gif && (!validGif(gif.gif) || !canPostExpression(getChannel(id)))) return false;
  const timestamp = drafts.get(id);
  const value = getDraft(id);
  const reply = useUIState.getState().replies[id];
  const uploads = !input || "command" in input ? store.uploads[id] : undefined;
  const attached = input ? undefined : store.stickers[id];
  const { content, sticker, tts, command, locked } = stickerAsText(channel, draftContent(channel, value, input), attached);
  if (!content && !uploads?.length && !sticker) return false;
  const revision = authRevision;
  const current = () => useScheduledMessages.getState().drafts === drafts && authRevision === revision && getCurrentUserId() === author.id;
  if (exceedsLimit(id, content, messageLengthLimit(author.premium_type), command)) return false;
  if (timestamp != null) {
    const problem = scheduleError(timestamp, scheduleRange());
    if (problem) throw new Error(problem);
  }
  const allowed = checkSend(channel, content);
  if (allowed !== true) {
    if (!await allowed || !current() || drafts.get(id) !== timestamp || getDraft(id) !== value ||
      useUIState.getState().replies[id] !== reply || (uploads && useComposerStore.getState().uploads[id] !== uploads) ||
      (attached && useComposerStore.getState().stickers[id] !== attached)) return false;
  }
  stopTyping(id);
  let attachments: UploadedAttachment[] | undefined;
  if (uploads?.length && ordinaryFiles(uploads)) {
    const uploaded = await uploadDraft(channel, uploads, fileLimitMB(author.premium_type, getGuild(channel.guild_id)));
    if (!uploaded || useComposerStore.getState().uploading[id]?.files !== uploads) return false;
    attachments = uploaded;
  }
  const messageReference = reply && { guild_id: channel.guild_id, channel_id: id, message_id: reply.messageId };
  const allowedMentions = reply && !reply.mention ? { parse: ["users", "roles", "everyone"], replied_user: false } : undefined;
  const submitted = { text: input ? undefined : value, reply, uploads, sticker: attached };
  try {
    if (drafts.get(id) !== timestamp || !current() || guildVerification(channel.guild_id)) return false;
    if (sticker && !canSendSticker(id, sticker)) return false;
    if (command && uploads?.length) requireBuiltin(channel, command);
    if (uploads?.length && !attachments) {
      const unchanged = () => current() && drafts.get(id) === timestamp && getDraft(id) === value && useUIState.getState().replies[id] === reply;
      const delivered = await deliverClipDraft(id, uploads, { content, reply, tts, timestamp, stickers: sticker && [sticker.id] }, unchanged);
      if (!delivered || !current()) return false;
      clearSubmitted(id, submitted);
      if (timestamp && drafts.get(id) === timestamp) setDraftTime(id);
      return timestamp;
    }
    if (timestamp != null) {
      const scheduled = await scheduleMessage(id, timestamp, {
        content, attachments, message_reference: messageReference, allowed_mentions: allowedMentions, sticker_ids: sticker && [sticker.id],
      }, current);
      if (!scheduled) return false;
      clearSubmitted(id, submitted);
      if (drafts.get(id) === timestamp) setDraftTime(id);
      return timestamp;
    }
    const nonce = createNonce();
    const result = sendMessage(id, content, { nonce, attachments, messageReference, allowedMentions, stickers: sticker && [sticker], tts });
    const shown = isShown(id, nonce);
    if (shown) {
      clearSubmitted(id, submitted);
      onShown?.();
    }
    if (locked?.length) explainLockedEmoji(channel, locked);
    const sent = await result;
    if (!current() || !sent && !shown) return false;
    if (!sent) return;
    if (!shown) clearSubmitted(id, submitted);
    if (!attachments) recordExpressionUse(sticker, gif);
  } finally {
    if (uploads && useComposerStore.getState().uploading[id]?.files === uploads) {
      useComposerStore.setState((s) => ({ uploading: { ...s.uploading, [id]: undefined } }));
    }
  }
}
