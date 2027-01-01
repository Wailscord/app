import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Message, User } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import type { APIResponse, CaptchaSolution, ClipSubmission, DiscordError, MFAVerification, RequestOptions, SendMessageInput } from "@/platform/types";
import { Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { ANNOUNCEMENT_TEXT_ID, editableTextComponent, hasFlag, isEditableMessage, MessageFlags, MessageType } from "@/views/chat/constants";
import { t } from "@/i18n";
import { emit, on } from "../dispatcher";
import { announce } from "@/components/common/announce";
import { autoModText, isAutoModBlock, setAutoModNotice } from "../autoModNotices";
import { getChannel } from "../channel";
import { dropChatUpload, getChatUpload } from "../chatUploads";
import { isLurkingGuild } from "../guild";
import { guildVerification } from "../guildVerification";
import { canReadHistory, channelBarrier } from "../channelAccess";
import { afterBatch } from "../core";
import { getChannelMessages, getMessage, type ClientMessage, type LoadKind } from "../message";
import type { PassiveUpdate } from "../normalize";
import { canManageOfficialMessages } from "../officialMessages";
import { can } from "../permission";
import { missedMessages } from "../readState";
import { getRolePreview } from "../rolePreview";
import { checkDowntimeDenial, downtimeLogin } from "../restrictedHours";
import { getOpenChannelIds } from "../selected";
import { explainSendFailure } from "../sendFailures";
import { holdSlowmode, startSlowmode } from "../slowmode";
import { canSendSticker, knownSticker } from "../stickerAccess";
import { getCurrentUser, useUserStore } from "../user";
import { requestMembers } from "./members";
import { readMFAStepUpChallenge, withMFA } from "./mfa";

export const MESSAGES_PER_PAGE = 50;

export class DiscordAPIError extends Error {
  readonly status: number;
  readonly code: number | undefined;
  readonly body: DiscordError;
  constructor(status: number, body: DiscordError) {
    super(body.message ?? `HTTP ${status}`);
    this.name = "DiscordAPIError";
    this.status = status;
    this.code = body.code;
    this.body = body;
  }
}

export class ActionError extends DiscordAPIError {
  readonly title: string;
  constructor(cause: DiscordAPIError, title: string, message: string) {
    super(cause.status, { ...cause.body, message });
    this.name = "ActionError";
    this.title = title;
  }
}

export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  query?: Record<string, string[]>,
  options?: RequestOptions,
  signal?: AbortSignal,
  beforeWrite?: () => void,
): Promise<T> {
  return (await requestInSession<T>(method, path, body, query, options, signal, beforeWrite)).body;
}

export interface ChallengeProof { captcha?: CaptchaSolution; mfa?: MFAVerification }

const needsCaptcha = (status: number, body: DiscordError | null | undefined) =>
  status === 400 && Array.isArray(body?.captcha_key) && body.captcha_key.length > 0;

export function challenged(response: APIResponse<DiscordError | null>): boolean {
  return !!response.mfaError || needsCaptcha(response.status, response.body) || !!readMFAStepUpChallenge(response);
}

export function sendRequest<T>(method: string, path: string, query: Record<string, string[]> | null, body: unknown, options: RequestOptions = {}) {
  return Object.values(options).some((value) => value !== undefined)
    ? DiscordService.requestWithOptions<T & DiscordError>(method, path, query, body, options)
    : DiscordService.request<T & DiscordError>(method, path, query, body);
}

export async function sendInSession<T>(
  send: (proof: ChallengeProof) => Promise<APIResponse<T>>, current?: () => void, signal?: AbortSignal,
): Promise<APIResponse<T>> {
  const epoch = sessionEpoch;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== sessionEpoch) throw new DOMException("The Discord session changed", "AbortError");
    current?.();
  };
  for (let captcha: CaptchaSolution | undefined; ;) {
    const solved = captcha;
    try {
      return await responseInSession(withMFA((mfa) => {
        check();
        return send({ captcha: solved, mfa });
      }, signal));
    } catch (error) {
      if (!(error instanceof DiscordAPIError) || !needsCaptcha(error.status, error.body)) throw error;
      const { promptForCaptcha } = await import("@/views/menus/captcha");
      captcha = await promptForCaptcha(error.body, check, signal);
    }
  }
}

export function requestInSession<T>(
  method: string,
  path: string,
  body?: unknown,
  query?: Record<string, string[]>,
  options?: RequestOptions,
  signal?: AbortSignal,
  beforeWrite?: () => void,
): Promise<APIResponse<T & DiscordError>> {
  return sendInSession((proof) => {
    if (method !== "GET" && method !== "HEAD") {
      const guildId = /^\/guilds\/([^/]+)/.exec(path)?.[1];
      const channelId = /^\/channels\/([^/]+)/.exec(path)?.[1];
      const leavingId = /^\/users\/@me\/guilds\/([^/]+)$/.exec(path)?.[1];
      const joinOrApplication = method === "PUT" && /^\/guilds\/[^/]+\/members\/@me$/.test(path) ||
        (method === "POST" || method === "PUT" || method === "DELETE") && /^\/guilds\/[^/]+\/requests\/@me$/.test(path);
      const leavingPreview = typeof body === "object" && body != null && "lurking" in body && body.lurking === true;
      if ((guildId && isLurkingGuild(guildId) && !joinOrApplication) ||
          (channelId && isLurkingGuild(getChannel(channelId)?.guild_id)) ||
          (leavingId && isLurkingGuild(leavingId) && !leavingPreview)) {
        throw new DiscordAPIError(403, { code: 50001, message: t("RW4lJz") });
      }
    }
    return sendRequest<T>(method, path, query ?? null, body, { ...options, ...proof });
  }, beforeWrite, signal);
}

export async function responseInSession<T>(request: Promise<APIResponse<T>>): Promise<APIResponse<T>> {
  const epoch = sessionEpoch, login = downtimeLogin();
  const res = await request;
  if (epoch !== sessionEpoch) throw new DOMException("The Discord session changed", "AbortError");
  if (res.status === 0 || res.status >= 400) {
    checkDowntimeDenial(login, res);
    throw new DiscordAPIError(res.status, (res.body ?? {}) as DiscordError);
  }
  return res;
}

export interface LoadOptions {
  before?: string;
  after?: string;
  around?: string;
  limit?: number;
  flash?: boolean;
}

let sessionEpoch = 0;
let loadSeq = 0;
const latestLoad = new Map<string, number>();

on(["READY", "LOGOUT"], () => {
  sessionEpoch++;
  latestLoad.clear();
});

export async function loadMessages(channelId: string, o: LoadOptions = {}): Promise<void> {
  const channel = getChannel(channelId);
  if (!channel || channelBarrier(channel, channel.guild_id ?? null)) return;
  if (!canReadHistory(channel)) {
    emit("OPEN_LIVE_STREAM", { channelId });
    return;
  }
  const kind: LoadKind = o.around != null ? "around" : o.before != null ? "before" : o.after != null ? "after" : "initial";
  const limit = o.limit ?? (kind === "around" ? 30 : MESSAGES_PER_PAGE);
  const token = ++loadSeq;
  const epoch = sessionEpoch;
  latestLoad.set(channelId, token);
  const finish = () => {
    if (epoch !== sessionEpoch || latestLoad.get(channelId) !== token) return false;
    latestLoad.delete(channelId);
    return getChannelMessages(channelId).loading != null && canReadHistory(channel);
  };
  emit("LOAD_MESSAGES", { channelId, kind, around: o.around, flash: o.flash });
  const login = downtimeLogin();
  let res: APIResponse<Message[] & DiscordError>;
  try {
    res = await DiscordService.fetchMessages<Message[] & DiscordError>(channelId, { before: o.before, after: o.after, around: o.around, limit });
    checkDowntimeDenial(login, res);
  } catch (err) {
    if (!finish()) return;
    emit("LOAD_MESSAGES_FAILURE", { channelId });
    throw err;
  }
  if (!finish()) return;
  if (res.status === 0 || res.status >= 400) {
    emit("LOAD_MESSAGES_FAILURE", { channelId });
    throw new DiscordAPIError(res.status, res.body);
  }
  if (res.body.some((message) => message.channel_id !== channelId)) {
    emit("LOAD_MESSAGES_FAILURE", { channelId });
    throw new Error("Received messages for a different channel.");
  }
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: res.body, kind, limit, around: o.around });
  const guildId = getChannel(channelId)?.guild_id;
  if (guildId != null) requestMembers(guildId, res.body.flatMap((m) => [m.author.id, ...m.mentions.map((u) => u.id)]));
}

on<PassiveUpdate>("PASSIVE_UPDATE_V2", ({ updated_channels }) => afterBatch(() => {
  for (const id of getOpenChannelIds()) {
    const missed = updated_channels?.some((c) => c.id === id) ? missedMessages(id) : undefined;
    if (missed) loadMessages(id, missed).catch((err: unknown) => console.error("[messages] missed messages", err));
  }
}));

export async function ensureMessages(channelId: string): Promise<void> {
  const cm = getChannelMessages(channelId);
  if ((cm.ready && !cm.cached) || cm.loading != null) return;
  await loadMessages(channelId);
}

export interface SendOptions {
  messageReference?: SendMessageInput["message_reference"];
  allowedMentions?: SendMessageInput["allowed_mentions"];
  flags?: number;
  stickers?: Message["sticker_items"];
  tts?: boolean;
  attachments?: SendMessageInput["attachments"];
  optimistic?: boolean;
  nonce?: string;
  location?: string;
}

export function messageContent(content: string, flags = 0) {
  if (/^@silent(\s|$)/.test(content)) {
    content = content.replace(/^@silent\s*/, "");
    if (!hasFlag(flags, MessageFlags.SUPPRESS_NOTIFICATIONS)) flags += MessageFlags.SUPPRESS_NOTIFICATIONS;
  }
  return { content, flags };
}

export function outgoingMessageFlags(channelId: string, flags = 0) {
  const channel = getChannel(channelId);
  const marked = hasFlag(flags, MessageFlags.IS_GUILD_OFFICIAL);
  if (channel && canManageOfficialMessages(channel) && can(Permissions.SEND_MESSAGES, channel) && !channelBarrier(channel, channel.guild_id ?? null)) {
    return marked ? flags : flags + MessageFlags.IS_GUILD_OFFICIAL;
  }
  if (marked) throw new DiscordAPIError(403, { code: 50013, message: t("RW4lJz") });
  return flags;
}

let sending = 0;
export const sendQueueFull = () => sending > 5;

const sends = new Map<string, Promise<unknown>>();
function inOrder<T>(channelId: string, send: () => Promise<T>): Promise<T> {
  const before = sends.get(channelId);
  const result = before ? before.then(send) : send();
  const settled = result.catch(() => undefined).then(() => { if (sends.get(channelId) === settled) sends.delete(channelId); });
  sends.set(channelId, settled);
  return result;
}

type PendingSend = NonNullable<ClientMessage["pendingSend"]>;

function optimistic(channelId: string, body: PendingSend, author: User): ClientMessage {
  const { content, nonce, message_reference: reference } = body;
  return {
    id: nonce,
    channel_id: channelId,
    author,
    content,
    timestamp: new Date().toISOString(),
    edited_timestamp: null,
    tts: body.tts ?? false,
    mention_everyone: false,
    mentions: [],
    mention_roles: [],
    attachments: [],
    embeds: [],
    pinned: false,
    type: reference != null && reference.type !== 1 ? 19 : 0,
    nonce,
    message_reference: reference == null ? undefined : { ...reference, type: reference.type === 1 ? 1 : 0 },
    flags: body.flags,
    state: "SENDING",
    pendingSend: body,
  };
}

export async function sendMessage(channelId: string, text: string, o: SendOptions = {}): Promise<Message | null> {
  const { content, flags } = messageContent(text, o.flags);
  const nonce = o.nonce ?? createNonce();
  if (content === "" && o.messageReference?.type !== 1 && !o.stickers?.length && !o.attachments?.length && !getChatUpload(nonce)) return null;
  return sendPrepared(channelId, {
    content,
    nonce,
    tts: o.tts ?? false,
    flags: outgoingMessageFlags(channelId, flags),
    message_reference: o.messageReference,
    allowed_mentions: o.allowedMentions,
    sticker_ids: o.stickers?.map((sticker) => sticker.id),
    attachments: o.attachments,
    location: o.location,
  }, o.optimistic !== false, o.stickers);
}

export async function sendThemeMessage(channelId: string, text: string, nonce: string, theme: NonNullable<SendMessageInput["shared_client_theme"]>) {
  const me = getCurrentUser();
  if (me?.premium_type !== 2) return null;
  return sendPrepared(channelId, { ...messageContent(text, outgoingMessageFlags(channelId)), nonce, account_id: me.id, shared_client_theme: theme }, false);
}

export async function sendCheckpointMessage(channelId: string, text: string, nonce: string, sessionId: string,
  audience: NonNullable<SendMessageInput["checkpoint_audience"]>, card: SendMessageInput["checkpoint_card_type"], current: () => boolean) {
  const me = getCurrentUser();
  const { content, flags } = messageContent(text);
  if (!me || !sessionId || !current() || card == null && !content) return null;
  return sendPrepared(channelId, { content, nonce, flags: outgoingMessageFlags(channelId, flags), account_id: me.id,
    session_id: sessionId, checkpoint_audience: audience, checkpoint_card_type: card }, false, undefined, current);
}

export async function sendClipMessage(channelId: string, nonce: string, sessionId: string,
  audience: NonNullable<SendMessageInput["clip_audience"]>, payload: NonNullable<SendMessageInput["local_clips"]> | string,
  current: () => boolean, signal: AbortSignal) {
  const me = getCurrentUser();
  if (!me || !sessionId || !current() || signal.aborted) return null;
  const { content, flags } = messageContent(typeof payload === "string" ? payload : "");
  if (typeof payload === "string" && !content) return null;
  return sendPrepared(channelId, { content, nonce, account_id: me.id, session_id: sessionId, clip_audience: audience,
    local_clips: typeof payload === "string" ? undefined : payload, flags: outgoingMessageFlags(channelId, flags) }, false, undefined, current, signal);
}

export function sendClipDraft(channelId: string, input: ClipSubmission, current: () => boolean, signal: AbortSignal) {
  if (input.clip_draft.scheduled_timestamp || signal.aborted || !current() || getCurrentUser()?.id !== input.account_id) return null;
  return sendPrepared(channelId, input, false, undefined, current, signal);
}

export async function sendActivityMessage(channelId: string, text: string, nonce: string, reply: {
  entry: MemberActivityEntry; sessionId: string; sourceChannelId?: string; current(): boolean;
}) {
  const { entry, sessionId, sourceChannelId, current } = reply;
  const me = getCurrentUser();
  const { content, flags } = messageContent(text);
  if (!me || !content || !sessionId || !current()) return null;
  return sendPrepared(channelId, {
    content, nonce, flags: outgoingMessageFlags(channelId, flags), tts: false,
    account_id: me.id, session_id: sessionId, source_channel_id: sourceChannelId, location: sourceChannelId ? "content_inventory_memberlist" : "overlay",
    content_inventory_entry: { unverified_content: entry },
  }, false, undefined, current);
}

async function uploadFirst(channelId: string, body: PendingSend, stale: () => boolean): Promise<boolean> {
  const { nonce } = body;
  const upload = getChatUpload(nonce);
  if (!upload || body.attachments) return true;
  const release = holdSlowmode(channelId);
  try {
    const attachments = await upload.send();
    if (stale()) return false;
    if (attachments) {
      body.attachments = attachments;
      return getChatUpload(nonce) != null;
    }
    emit("MESSAGE_DELETE", { id: nonce, channel_id: channelId });
  } catch (err) {
    if (stale()) return false;
    emit("MESSAGE_SEND_FAILED", { channelId, nonce, message: String(err) });
    if (!getMessage(channelId, nonce)) dropChatUpload(nonce);
  } finally {
    release();
  }
  return false;
}

async function sendPrepared(channelId: string, body: PendingSend, showPending: boolean,
  stickers?: Message["sticker_items"], current?: () => boolean, clipSignal?: AbortSignal): Promise<Message | null> {
  const channel = getChannel(channelId);
  if (isLurkingGuild(channel?.guild_id)) throw new DiscordAPIError(403, { code: 50001, message: t("RW4lJz") });
  if (guildVerification(channel?.guild_id)) throw new DiscordAPIError(403, { code: 50013, message: t("U/uodt") });
  if (channel?.guild_id && getRolePreview(channel.guild_id) &&
    (channelBarrier(channel, channel.guild_id) || !can(Permissions.SEND_MESSAGES, channel) ||
      ((body.attachments?.length || body.local_clips?.length || getChatUpload(body.nonce)) && !can(Permissions.ATTACH_FILES, channel)) || (body.tts && !can(Permissions.SEND_TTS_MESSAGES, channel)))) {
    throw new DiscordAPIError(403, { code: 50013, message: t("RW4lJz") });
  }
  const epoch = sessionEpoch;
  const { nonce } = body;
  const me = showPending ? getCurrentUser() : null;
  const wave = body.location === "send_wave";
  if (wave) {
    if (!me || (body.account_id && body.account_id !== me.id)) return null;
    body.account_id = me.id;
  }
  setAutoModNotice(nonce);
  if (me != null) {
    const message = optimistic(channelId, body, me);
    if (stickers) message.sticker_items = stickers.map(({ id, name, format_type }) => ({ id, name, format_type }));
    emit("MESSAGE_CREATE_OPTIMISTIC", message);
  }
  const login = downtimeLogin();
  const stale = () => epoch !== sessionEpoch && (me == null || getCurrentUser()?.id !== me.id);
  if (me && getChatUpload(nonce) && !await uploadFirst(channelId, body, stale)) return null;
  const post = () => DiscordService.sendMessage<Message & DiscordError>(channelId, body);
  let res: APIResponse<Message & DiscordError> | null;
  sending++;
  try {
    res = clipSignal ? await DiscordService.sendClips<Message & DiscordError>(channelId, body, clipSignal) :
      me == null ? await post() : await inOrder(channelId, async () => stale() ? null : post());
  } catch (err) {
    if (stale()) return null;
    if (me != null) emit("MESSAGE_SEND_FAILED", { channelId, nonce, message: wave ? t("Q0x94X") : String(err) });
    if (wave) return null;
    throw err;
  } finally {
    sending--;
  }
  if (!res || stale() || (current && !current())) return null;
  if (res.status === 0 || res.status >= 400) {
    checkDowntimeDenial(login, res);
    if (body.content_inventory_entry || body.checkpoint_audience || body.clip_audience) throw new DiscordAPIError(res.status, { code: res.body?.code, retry_after: res.body?.retry_after });
    if (wave) {
      emit("MESSAGE_SEND_FAILED", { channelId, nonce, message: t(res.status === 429 ? "Whhv4w" : "Q0x94X") });
      if (res.status === 429) throw new DiscordAPIError(429, {});
    } else if (me != null) {
      emit("MESSAGE_SEND_FAILED", { channelId, nonce, code: res.body.code, message: res.body.message });
    }
    explainSendFailure(channelId, nonce, res.status, res.body, body.message_reference?.type === 1);
    return null;
  }
  if ((body.content_inventory_entry || body.checkpoint_audience || body.clip_audience) && (res.status !== 200 || !res.body?.id || res.body.channel_id !== channelId ||
    res.body.author?.id !== body.account_id || (res.body.nonce != null && res.body.nonce !== nonce))) return null;
  emit("MESSAGE_CREATE", me != null && res.body.nonce == null ? { ...res.body, nonce } : res.body);
  startSlowmode(channelId);
  return res.body;
}

export async function retrySend(message: ClientMessage): Promise<Message | null> {
  if (message.interaction) {
    await (await import("./commandMessage")).retryCommand(message);
    return null;
  }
  const wave = message.pendingSend?.location === "send_wave" ? await import("./directWave") : null;
  const current = getMessage(message.channel_id, message.id);
  if (current?.state !== "SEND_FAILED" || !current.pendingSend || current.pendingSend !== message.pendingSend || current.author.id !== getCurrentUser()?.id) return null;
  const { channel_id, pendingSend } = current;
  if (pendingSend.content_inventory_entry) return null;
  if (pendingSend.location === "send_wave" && !wave?.canRetryDirectWave(current)) return null;
  const stickerIds = pendingSend.sticker_ids;
  if (!wave && stickerIds?.some((id) => {
    const sticker = knownSticker(id);
    return !sticker || !canSendSticker(channel_id, sticker);
  })) return null;
  const flags = outgoingMessageFlags(channel_id, pendingSend.flags);
  const session = useUserStore.getState().authSession;
  const sent = await sendPrepared(channel_id, flags === pendingSend.flags ? pendingSend : { ...pendingSend, flags }, true, current.sticker_items);
  if (sent && stickerIds?.length && session === useUserStore.getState().authSession && current.author.id === getCurrentUser()?.id) {
    emit("STICKER_TRACK_USAGE", { stickerIds });
  }
  return sent;
}

export function deleteFailedMessage(message: ClientMessage): void {
  emit("MESSAGE_DELETE", { id: message.id, channel_id: message.channel_id });
  announce(t("RYMs7s"));
}

function editBody(message: Message, content: string) {
  const body: Pick<Message, "content" | "components"> & Pick<SendMessageInput, "allowed_mentions"> = { content };
  if (message.type === MessageType.REPLY) {
    const ref = message.message_reference;
    const target = message.referenced_message === undefined && ref?.message_id
      ? getMessage(ref.channel_id ?? message.channel_id, ref.message_id)
      : message.referenced_message;
    if (!target || !message.mentions.some((user) => user.id === target.author.id)) {
      body.allowed_mentions = { parse: ["users", "roles", "everyone"], replied_user: false };
    }
  }
  if (hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2)) {
    const components = message.components ?? [];
    body.content = "";
    const text = editableTextComponent(message);
    body.components = components.filter((component) => component !== text);
    if (content) body.components.splice(components[0]?.type === 12 ? 1 : 0, 0, { type: 10, id: ANNOUNCEMENT_TEXT_ID, content });
  }
  return body;
}

export async function editMessage(channelId: string, messageId: string, content: string): Promise<void> {
  const current = getMessage(channelId, messageId);
  if (!current) throw new Error(t("U8Rr2l"));
  if (current.author.id !== getCurrentUser()?.id || !isEditableMessage(current)) throw new Error(t("zl4Weq"));
  let updated: Message;
  try {
    updated = await api<Message>("PATCH", `/channels/${channelId}/messages/${messageId}`, editBody(current, content));
  } catch (error) {
    const blocked = error instanceof DiscordAPIError && isAutoModBlock(error.code);
    announce(t(blocked ? "Hym4ix" : "Atp7FP"));
    if (!blocked) throw error;
    setAutoModNotice(messageId, { text: autoModText(channelId, error.body, true), edit: true });
    return;
  }
  emit("MESSAGE_UPDATE", updated);
  setAutoModNotice(messageId);
  announce(t("0x1HBD"));
}

export async function deleteMessage(channelId: string, messageId: string): Promise<void> {
  await api("DELETE", `/channels/${channelId}/messages/${messageId}`);
  emit("MESSAGE_DELETE", { id: messageId, channel_id: channelId });
  announce(t("RYMs7s"));
}

export interface PinsPage {
  items: { pinned_at: string; message: Message }[];
  has_more: boolean;
}

export function fetchPins(channelId: string, before?: string): Promise<PinsPage> {
  const query: Record<string, string[]> = { limit: ["25"] };
  if (before != null) query.before = [before];
  return api<PinsPage>("GET", `/channels/${channelId}/messages/pins`, undefined, query);
}

export async function ackPins(channelId: string): Promise<void> {
  await api("POST", `/channels/${channelId}/pins/ack`);
  emit("CHANNEL_PINS_ACK", { channel_id: channelId, timestamp: getChannel(channelId)?.last_pin_timestamp ?? undefined });
}
