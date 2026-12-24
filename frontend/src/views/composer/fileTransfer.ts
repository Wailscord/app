import type { Channel } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { t } from "@/i18n";
import { DiscordService, isMock } from "@/platform/native";
import type { AttachmentFile, ChannelUpload } from "@/platform/types";
import { can, getChannel, getCurrentUser, isBlocked, isPrivateChannel, isThread, isUnavailable } from "@/stores";
import { codedLinkSession } from "@/stores/codedLinks";
import { getGuild } from "@/stores/guild";
import { guildVerification } from "@/stores/guildVerification";
import { useLurkingStore } from "@/stores/lurking";
import { base64 } from "@/utils/mediaBytes";
import { Permissions } from "@/utils/permissions";
import { fileLimitMB, fileSelectionError } from "@/views/forum/files";
import { toBase64 } from "./toBase64";

const chunk = 1 << 20;
export type Source = { file: File; filename?: string; spoiler?: boolean; description?: string };
type Options = { check(): void; signal: AbortSignal; advance?(bytes: number): void; keepNames?: boolean };
type Send<T> = (files: AttachmentFile[], input: string | undefined, signal: AbortSignal) => Promise<T>;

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

export function uploadAudience(channel: Channel): ChannelUpload["audience"] {
  return { type: channel.type, guildId: channel.guild_id, recipientIds: channel.recipient_ids?.slice() ?? channel.recipients?.map(user => user.id) };
}

function describeFile(channelId: string, item: Source, keepName = false): AttachmentFile {
  const { file, spoiler, description } = item;
  const name = item.filename?.trim() || file.name;
  return { name: keepName ? name : applyHooks("upload.filename", name, { channelId, file }), contentType: file.type, spoiler, description };
}

async function writeChunks(id: string, items: Source[], signal: AbortSignal, { check, advance }: Options) {
  let offset = 0;
  for (const { file } of items) {
    for (let start = 0; start < file.size; start += chunk) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(await file.slice(start, start + chunk).arrayBuffer());
      signal.throwIfAborted();
      check();
      if (bytes.length !== Math.min(chunk, file.size - start)) throw new Error(t("AUIsQU"));
      await DiscordService.writeAttachmentChunk(id, offset, base64(bytes), signal);
      offset += bytes.length;
      advance?.(offset);
    }
  }
}

export async function withAttachmentInput<T>(channelId: string, items: Source[], options: Options, send: Send<T>): Promise<T> {
  const { signal, check } = options;
  signal.throwIfAborted();
  check();
  const total = items.reduce((sum, item) => sum + item.file.size, 0);
  const metadata = (item: Source) => describeFile(channelId, item, options.keepNames);
  if (total <= chunk) {
    const files = await Promise.all(items.map(async item => ({ ...metadata(item), data: await toBase64(item.file) })));
    signal.throwIfAborted();
    check();
    options.advance?.(total);
    return send(files, undefined, signal);
  }
  if (isMock) return send(items.map(item => ({ ...metadata(item), local: item.file })), undefined, signal);
  const account = getCurrentUser(), session = useLurkingStore.getState().sessionId;
  if (!account || !session) throw new Error(t("IYKTTc"));
  const id = await DiscordService.openAttachmentInput(account.id, session, channelId, total, signal);
  const stop = new AbortController();
  const active = AbortSignal.any([signal, stop.signal]);
  try {
    active.throwIfAborted();
    check();
    const files = items.map(item => ({ ...metadata(item), size: item.file.size }));
    const [result] = await Promise.all([send(files, id, active), writeChunks(id, items, active, options)]);
    return result;
  } catch (error) {
    stop.abort();
    await DiscordService.cancelAttachmentInput(id).catch(() => undefined);
    throw error;
  }
}

export async function uploadFiles(channel: Channel, items: Source[], kind: ChannelUpload["kind"], options: Options) {
  const account = getCurrentUser();
  const { sessionId } = useLurkingStore.getState();
  if (!account || !sessionId) throw new Error(t("IYKTTc"));
  const signal = AbortSignal.any([options.signal, codedLinkSession()]);
  const audience = uploadAudience(channel);
  const files = items.map(item => item.file);
  const check = () => {
    signal.throwIfAborted();
    options.check();
    const target = getChannel(channel.id);
    const user = getCurrentUser();
    const ids = target?.recipient_ids ?? target?.recipients?.map(u => u.id);
    if (!target || user?.id !== account.id || useLurkingStore.getState().sessionId !== sessionId ||
      target.type !== audience.type || target.guild_id !== audience.guildId || ids?.length !== audience.recipientIds?.length ||
      ids?.some((id, i) => id !== audience.recipientIds?.[i])) throw new Error(t("IYKTTc"));
    const issue = fileSelectionError(files, 0, fileLimitMB(user.premium_type, getGuild(channel.guild_id)));
    if (issue) throw new Error(issue);
  };
  const result = await withAttachmentInput(channel.id, items, { check, signal, advance: options.advance, keepNames: kind === "voice" }, (files, input, active) =>
    DiscordService.uploadAttachments(channel.id, files, { kind, input, audience, account_id: account.id, session_id: sessionId }, active));
  check();
  if (result?.length !== items.length || result.some(a => !a?.uploaded_filename)) throw new Error(t("AUIsQU"));
  return result;
}
