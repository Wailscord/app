import { isRecord } from "./rest/core";
import { forwardParts } from "@/discord/forward";
import { WELCOME_STICKERS } from "@/discord/greet";
import { spotifyHost, spotifyParty } from "@/discord/spotify";
import { streamGame } from "@/discord/streamRequest";
import { watchHost } from "@/discord/watchInvite";
import { ChannelType, type Attachment, type Channel, type Message, type StickerItem, type User } from "@/discord/types";
import { isThread } from "@/stores/channel";
import { createNonce } from "@/utils/snowflake";
import { readColors } from "@/utils/clientTheme";
import { AttachmentFlags, MessageFlags } from "@/views/chat/constants";
import type { APIResponse, ClipSubmission, GameInviteRequest, GameJoinRequest, GameJoinTarget, MessageQuery, PostMessageInput, SendMessageInput, SpotifyInviteRequest, StreamRequest, UploadFile, UploadedAttachment, WatchInviteRequest } from "../types";
import { dispatch, later } from "./emitter";
import { findSticker } from "./fixtures/expression";
import { gameInvite } from "./fixtures/channelActivity";
import { PRESENCES } from "./fixtures/presences";
import { mockGameApplications } from "./gameApplications";
import { validActivityReply } from "./memberActivity";
import { mockCheckpointCard, validCheckpointTarget } from "./checkpoint";
import { clipAttachments } from "./clips";
import { mockConnections } from "./rest/connections";
import { openDM } from "./rest/people";
import { messageMember } from "./fixtures/kit";
import { ALL_USERS, ME, U } from "./fixtures/users";
import { mockState, type MockState } from "./state";
import { desktopSession } from "./snapshot";
import { iso } from "./util";
import { appendMessage } from "./threadMessages";
import { acceptThreadMessage, threadAccess } from "./threadMembers";
import { settingsProto } from "../../discord/proto";

interface Uploaded {
  attachment: Attachment;
  channelId: string;
}

const uploads = new Map<string, Uploaded>();
const USERS = new Map(ALL_USERS.map((u) => [u.id, u]));

export function mergeProto(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out = { ...base };
  for (const [k, value] of Object.entries(patch)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    const section: Record<string, unknown> = { ...(base[k] as object), ...(value as object) };
    for (const field in section) if (section[field] === null) delete section[field];
    out[k] = section;
  }
  return out;
}

function expandEntrancePatch(base: Record<string, unknown>, patch: Record<string, unknown>) {
  const updates = isRecord(patch.guilds) && patch.guilds.guilds;
  if (!isRecord(updates)) return patch;
  const keys = Object.keys(updates);
  const id = keys[0], update = updates[id];
  if (keys.length !== 1 || !isRecord(update) || Object.keys(update).length !== 1 || !("joinSound" in update)) return patch;
  const map = isRecord(base.guilds) && isRecord(base.guilds.guilds) ? base.guilds.guilds : {};
  const row: Record<string, unknown> = isRecord(map[id]) ? { ...map[id] } : {};
  if (update.joinSound === null) delete row.joinSound;
  else row.joinSound = update.joinSound;
  return { ...patch, guilds: { ...patch.guilds as object, guilds: { ...map, [id]: row } } };
}

export function updateSettings(patch: Record<string, unknown>, type: 1 | 2): void {
  const s = mockState();
  const decoded = type === 1 ? mergeProto(s.settings, expandEntrancePatch(s.settings, patch)) : mergeProto(s.frecency, patch);
  if (type === 1) {
    s.settings = decoded;
    const appearance = patch.appearance as { theme?: string; clientThemeSettings?: { customUserThemeSettings?: unknown } } | undefined;
    const custom = readColors(appearance?.clientThemeSettings?.customUserThemeSettings);
    if (custom) s.savedTheme = { colors: custom.colors, base_theme: appearance?.theme === "LIGHT" ? 2 : 3,
      base_mix: custom.baseMix, gradient_angle: custom.gradientAngle };
  } else s.frecency = decoded;
  dispatch("USER_SETTINGS_PROTO_UPDATE", { settings: { type, proto: settingsProto(decoded, type) }, partial: false, decoded });
  if (type === 1 && patch.status != null && s.registered.current) dispatch("SESSIONS_REPLACE", [desktopSession(s)]);
}

export function uploadAttachments(channelId: string, files: (UploadFile & { local?: File })[]): UploadedAttachment[] {
  return files.map((file, i) => {
    const filename = file.spoiler === true && !file.name.startsWith("SPOILER_") ? `SPOILER_${file.name}` : file.name;
    const id = createNonce();
    const uploadedFilename = `mock-uploads/${id}/${filename}`;
    const contentType = file.contentType ?? "application/octet-stream";
    const data = file.data ?? "";
    const url = file.local ? URL.createObjectURL(file.local) : `data:${contentType};base64,${data}`;
    const size = file.local?.size ?? (Math.floor(data.length * 3 / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0));
    const uploaded: UploadedAttachment = { id: String(i), filename, uploaded_filename: uploadedFilename, description: file.description, is_spoiler: file.spoiler, original_content_type: contentType };
    uploads.set(uploadedFilename, {
      channelId,
      attachment: { id, filename, description: file.description, content_type: contentType, original_content_type: contentType, url, proxy_url: url, size, ...(contentType.startsWith("image/") ? { width: 640, height: 480 } : {}) },
    });
    return uploaded;
  });
}

export function prepareClipMessage(channelId: string, input: ClipSubmission): SendMessageInput {
  const state = mockState();
  const channel = state.channels.get(channelId);
  const { slots, files, reply_id, mention_reply, tts, sticker_ids } = input.clip_draft;
  const total = files.length + slots.length;
  if (!channel || !input.nonce || !slots.length || total > 10 || slots.length !== input.local_clips.length ||
    slots.some(({ index }, i) => !Number.isInteger(index) || index < 0 || index >= total || i > 0 && index <= slots[i - 1].index) ||
    files.some(file => "path" in file || !file.data && !("local" in file && file.local instanceof File)) ||
    (reply_id && !state.messages.get(channelId)?.some(message => message.id === reply_id))) {
    throw new Error("Invalid selection.");
  }
  const clips = clipAttachments(channel, input);
  const attachments = uploadAttachments(channelId, files);
  for (const [i, { index, spoiler }] of slots.entries()) {
    const attachment = clips[i];
    if (spoiler && !attachment.filename.startsWith("SPOILER_")) attachment.filename = `SPOILER_${attachment.filename}`;
    const filename = attachment.filename;
    const uploaded_filename = `mock-uploads/${crypto.randomUUID()}/${filename}`;
    uploads.set(uploaded_filename, { attachment, channelId });
    attachments.splice(index, 0, { id: String(index), filename, uploaded_filename, is_spoiler: spoiler, original_content_type: attachment.content_type });
  }
  attachments.forEach((file, i) => { file.id = String(i); });
  return { content: input.content, flags: input.flags, tts, attachments, sticker_ids,
    message_reference: reply_id ? { message_id: reply_id, channel_id: channelId, guild_id: channel.guild_id } : undefined,
    allowed_mentions: reply_id && !mention_reply ? { parse: ["users", "roles", "everyone"], replied_user: false } : undefined };
}

type UploadReference = Pick<UploadedAttachment, "uploaded_filename"> & Partial<UploadedAttachment>;

export function resolveUploads(attachments: UploadReference[] = [], forumId?: string): Attachment[] {
  return attachments.flatMap((a) => {
    const upload = uploads.get(a.uploaded_filename);
    if (!upload) return [];
    const file = upload.attachment;
    if (forumId != null) {
      if (upload.channelId !== forumId || file.filename !== a.filename) return [];
      if (a.is_thumbnail) return { ...file, flags: (file.flags ?? 0) | AttachmentFlags.IS_THUMBNAIL };
    }
    return a.waveform == null ? file : { ...file, duration_secs: a.duration_secs, waveform: a.waveform };
  });
}

function snapshots(target: Message, ref: NonNullable<SendMessageInput["message_reference"]>) {
  const parts = forwardParts(target, ref.forward_only);
  if (!parts) return;
  const { type, content, timestamp, edited_timestamp, flags, mentions, mention_roles, attachments, embeds, components, sticker_items, stickers } = parts;
  return [{ message: structuredClone({ type, content, timestamp, edited_timestamp, flags, mentions, mention_roles, attachments, embeds, components, sticker_items, stickers }) }];
}

export function messageMentions(content: string, replyTo?: User, allowed?: SendMessageInput["allowed_mentions"]) {
  const ids = new Set<string>();
  if (replyTo) ids.add(replyTo.id);
  for (const match of content.matchAll(/(?<!\\)(?:\\\\)*<@!?(\d+)>/g)) {
    if (allowed?.users != null ? allowed.users.includes(match[1]) : allowed?.parse == null || allowed.parse.includes("users")) ids.add(match[1]);
  }
  return {
    mention_everyone: (allowed?.parse == null || allowed.parse.includes("everyone")) && /@(everyone|here)\b/.test(content),
    mentions: Array.from(ids).flatMap((id) => USERS.get(id) ?? []),
    mention_roles: [...content.matchAll(/<@&(\d+)>/g)].flatMap((m) =>
      (allowed?.roles != null ? allowed.roles.includes(m[1]) : allowed?.parse == null || allowed.parse.includes("roles")) ? m[1] : []),
  };
}

function makeMessage(channelId: string, input: SendMessageInput, author: User, id = createNonce(), timestamp = iso(Date.now())): Message {
  const s = mockState();
  const guild = s.guildOf.get(channelId);
  const ref = input.message_reference;
  const target = ref?.message_id != null ? s.messages.get(ref.channel_id ?? channelId)?.find((m) => m.id === ref.message_id) : undefined;
  return {
    id,
    channel_id: channelId,
    guild_id: guild?.id,
    author,
    member: messageMember(guild ?? null, author.id),
    content: input.content,
    nonce: input.nonce,
    timestamp,
    edited_timestamp: null,
    ...messageMentions(input.content, ref?.type !== 1 && input.allowed_mentions?.replied_user !== false ? target?.author : undefined,
      input.clip_audience ? { parse: [] } : input.allowed_mentions),
    tts: input.tts ?? false,
    pinned: false,
    flags: (input.flags ?? 0) | (ref?.type === 1 ? 1 << 14 : 0),
    shared_client_theme: input.shared_client_theme,
    type: ref != null && ref.type !== 1 ? 19 : 0,
    message_reference: ref != null ? { ...ref, type: ref.type === 1 ? 1 : 0 } : undefined,
    referenced_message: ref != null && ref.type !== 1 ? target ?? null : undefined,
    message_snapshots: ref?.type === 1 && target != null ? snapshots(target, ref) : undefined,
    attachments: resolveUploads(input.attachments),
    sticker_items: (input.sticker_ids ?? []).map((id) => {
      const sticker = findSticker(id) ?? WELCOME_STICKERS.find((item) => item.id === id);
      return { id, name: sticker?.name ?? "Sticker", format_type: sticker?.format_type ?? 1 };
    }),
    embeds: [],
    components: input.checkpoint_card_type != null ? [mockCheckpointCard(s, input.checkpoint_card_type)] :
      input.content_inventory_entry ? [{ type: 16, id: 1, content_inventory_entry: input.content_inventory_entry.unverified_content }] : [],
  };
}

function acceptMessage(s: MockState, message: Message, input: PostMessageInput, delay: number): APIResponse | undefined {
  const channel = s.channels.get(message.channel_id);
  if (!channel) return { status: 404, body: { code: 10003, message: "Unknown Channel" } };
  const uploaded = input.local_clips?.length ?? input.attachments?.length ?? 0;
  if (message.attachments.length !== uploaded) return { status: 400, body: { code: 50035, message: "Invalid attachment" } };
  if (!input.content.trim() && !message.attachments.length && !message.sticker_items?.length && !message.message_snapshots?.length &&
      !message.activity && !input.poll && !message.shared_client_theme && input.checkpoint_card_type == null) {
    return { status: 400, body: { code: 50006, message: "Cannot send an empty message" } };
  }
  if (isThread(channel)) {
    const access = threadAccess(s, channel);
    if (!access?.canSend) return { status: 403, body: { code: 50013, message: "Missing Permissions" } };
    const mentions = channel.type === ChannelType.PRIVATE_THREAD && !input.clip_audience
      ? messageMentions(input.content, undefined, input.allowed_mentions).mentions.map((user) => user.id) : [];
    acceptThreadMessage(s, access, message, mentions, delay);
  } else appendMessage(s, message, delay);
}

export function gameJoinDestination(id: string) {
  const game = mockGameApplications(mockState());
  return game.state.isConnected && game.state.applicationId === id && !game.joined ? "offline-party" : "";
}

export function joinGame({ target, destination, channelId, messageId }: GameJoinRequest): APIResponse {
  const state = mockState();
  const host = PRESENCES.get(target.userId)?.activities.find((a) => a.application_id === target.applicationId);
  const invite = channelId && messageId ? state.messages.get(channelId)?.find((m) => m.id === messageId) : undefined;
  const allowed = messageId ? invite?.author.id === target.userId && invite.application?.id === target.applicationId &&
    invite.activity?.type === 1 && invite.activity.party_id === target.partyId : !!((host?.flags ?? 0) & 64) &&
    state.relationships.some((r) => r.user_id === target.userId && r.type === 1);
  if (!allowed || !destination || destination !== gameJoinDestination(target.applicationId) || !host ||
    host.session_id !== target.activitySessionId || host.party?.id !== target.partyId || gameInvite === "join-fail") {
    return { status: 403, body: { code: 50013, message: "Party unavailable" } };
  }
  mockGameApplications(state).joined = true;
  const session = desktopSession(state);
  dispatch("SESSIONS_REPLACE", [{ ...session, activities: [...session.activities, { ...host, session_id: "offline-player" }] }]);
  return { status: 200, body: null };
}

export function askToJoinGame(target: GameJoinTarget): APIResponse {
  const activity = PRESENCES.get(target.userId)?.activities.find((a) => a.application_id === target.applicationId);
  if (gameInvite === "ask-fail" || !activity || !((activity.flags ?? 0) & 2) || activity.session_id !== target.activitySessionId ||
    (activity.party?.id ?? "") !== target.partyId) return { status: 403, body: { code: 50013, message: "Party unavailable" } };
  const state = mockState();
  const dm = openDM({ body: { recipients: [target.userId] } }, state);
  if (dm.status !== 200) return dm;
  const message = makeMessage((dm.body as Channel).id, { content: "" }, ME);
  message.application = { id: target.applicationId, name: activity.name };
  message.activity = { type: 5, party_id: target.partyId || undefined };
  return acceptMessage(state, message, { content: "" }, 0) ?? dm;
}

function sameAudience(channel: Channel | undefined, audience: SpotifyInviteRequest["audience"]) {
  return channel?.type === audience.type && channel.guild_id === audience.guildId &&
    channel.recipient_ids?.length === audience.recipientIds?.length && !audience.recipientIds?.some((id, i) => id !== channel.recipient_ids?.[i]);
}

export function sendWatchInvite(req: WatchInviteRequest): APIResponse {
  const state = mockState(), channel = state.channels.get(req.channelId);
  const session = desktopSession(state);
  const peer = channel?.type === ChannelType.DM && channel.recipient_ids?.[0];
  const available = session.activities.some(a => watchHost(a) && a.application_id === req.applicationId && a.name === req.name &&
    (a.party?.id ?? "") === req.partyId && (a.session_id ?? "") === req.activitySessionId);
  if (!available || (state.settings.status as { showCurrentGame?: boolean })?.showCurrentGame !== true ||
    !["online", "idle", "dnd"].includes(session.status) || !sameAudience(channel, req.audience) ||
    peer && req.partyId && PRESENCES.get(peer)?.activities.some(a => a.party?.id === req.partyId)) {
    return { status: 403, body: { code: 50013, message: "Watch invitation unavailable" } };
  }
  const message = makeMessage(req.channelId, { content: "" }, ME);
  message.application = { id: req.applicationId, name: req.name };
  message.activity = { type: 4, party_id: req.partyId || undefined };
  return acceptMessage(state, message, { content: "" }, 0) ?? { status: 200, body: null };
}

export function sendSpotifyInvite(req: SpotifyInviteRequest): APIResponse {
  const state = mockState(), channel = state.channels.get(req.channelId);
  const session = desktopSession(state);
  const host = session.activities.find(a => spotifyHost(a, ME.id));
  const provider = mockConnections(state).accounts.find(a => a.type === "spotify");
  const peer = channel?.type === ChannelType.DM && channel.recipient_ids?.[0];
  if (!host || host.sync_id !== req.syncId || (host.session_id ?? "") !== req.activitySessionId ||
    !["online", "idle", "dnd"].includes(session.status) || !provider?.verified || provider.revoked || !provider.show_activity ||
    !sameAudience(channel, req.audience) || peer && PRESENCES.get(peer)?.activities.some(a => spotifyParty(a) === host.party?.id)) {
    return { status: 403, body: { code: 50013, message: "Listening party unavailable" } };
  }
  const message = makeMessage(req.channelId, { content: "" }, ME);
  message.activity = { type: 3, party_id: host.party?.id };
  return acceptMessage(state, message, { content: "" }, 0) ?? { status: 200, body: null };
}

export function sendStreamRequest(req: StreamRequest): APIResponse {
  const activity = PRESENCES.get(req.userId)?.activities.find(streamGame);
  if (req.applicationId !== activity?.application_id || req.activitySessionId !== activity?.session_id || req.partyId !== activity?.party?.id) {
    return { status: 403, body: { code: 50013, message: "Stream request unavailable" } };
  }
  const input = { content: `<@${req.userId}>` };
  const message = makeMessage(req.channelId, input, ME);
  if (activity) message.application = { id: req.applicationId, name: activity.name };
  message.activity = { type: 6, party_id: req.partyId };
  return acceptMessage(mockState(), message, input, 0) ?? { status: 200, body: { id: message.id } };
}

export function sendGameInvite(req: GameInviteRequest): APIResponse {
  const state = mockState();
  const request = req.messageId ? state.messages.get(req.channelId)?.find((row) => row.id === req.messageId) : undefined;
  const channel = state.channels.get(req.channelId), audience = req.audience;
  const authorized = audience ? !req.messageId && sameAudience(channel, audience) :
    request && request.author.id !== ME.id && request.activity?.type === 5 && request.application?.id === req.applicationId &&
    (request.activity.party_id == null || request.activity.party_id === req.partyId);
  const session = desktopSession(state);
  const activity = session.activities.find((a) => a.application_id === req.applicationId);
  const peer = channel?.type === ChannelType.DM && channel.recipient_ids?.[0];
  if (audience && ((state.settings.status as { showCurrentGame?: boolean })?.showCurrentGame !== true ||
    !["online", "idle", "dnd"].includes(session.status) || peer && PRESENCES.get(peer)?.activities.some(a =>
      a.application_id === req.applicationId && a.party?.id === req.partyId))) {
    return { status: 403, body: { code: 50013, message: "Game invitation unavailable" } };
  }
  const size = activity?.party?.size;
  const join = 1 << 1, embedded = 1 << 8;
  if (gameInvite === "request-fail" || !authorized || !req.partyId || activity?.party?.id !== req.partyId ||
    (activity.session_id ?? "") !== req.activitySessionId || activity.type !== 0 || ((activity.flags ?? 0) & (join | embedded)) !== join ||
    !size || size[0] < 0 || size[1] !== 0 && size[0] >= size[1]) {
    return { status: 403, body: { code: 50013, message: "Game invitation unavailable" } };
  }
  const message = makeMessage(req.channelId, { content: "" }, ME);
  message.application = request?.application ?? { id: req.applicationId, name: activity.name };
  message.activity = { type: 1, party_id: req.partyId };
  return acceptMessage(state, message, { content: "" }, 0) ?? { status: 200, body: null };
}

export function postGreeting(target: Message, sticker: StickerItem): Message {
  const reply = makeMessage(target.channel_id, {
    content: "",
    message_reference: { guild_id: target.guild_id, channel_id: target.channel_id, message_id: target.id },
  }, ME);
  reply.sticker_items = [sticker];
  reply.mentions = [target.author];
  appendMessage(mockState(), reply, 300);
  return reply;
}

function missingForward(message: Message): APIResponse | undefined {
  if (message.message_reference?.type === 1 && message.message_snapshots == null) {
    return { status: 404, body: { code: 10008, message: "Unknown Message" } };
  }
}

export async function sendMessage(channelId: string, input: SendMessageInput): Promise<APIResponse> {
  const s = mockState();
  const channel = s.channels.get(channelId);
  if (!channel) return { status: 404, body: { code: 10003, message: "Unknown Channel" } };
  const message = makeMessage(channelId, input, ME);
  const error = missingForward(message);
  if (error != null) return error;
  await new Promise<void>((resolve) => later(300, resolve));
  if (mockState() !== s || s.channels.get(channelId) !== channel) return { status: 404, body: { code: 10003, message: "Unknown Channel" } };
  if (input.content_inventory_entry && !validActivityReply(s, channelId, input)) return { status: 403, body: { code: 50001, message: "Missing Access" } };
  if ((input.checkpoint_audience || input.checkpoint_card_type != null) && !validCheckpointTarget(channel, input)) {
    return { status: 403, body: { code: 50001, message: "Missing Access" } };
  }
  if (input.clip_audience) message.attachments = clipAttachments(channel, input);
  const code = Number(/^!fail (\d{5,6})$/.exec(input.content)?.[1]);
  if (code) return { status: 400, body: { code, retry_after: code === 20016 ? 15 : undefined } };
  const rejected = acceptMessage(s, message, input, 0);
  if (rejected) return rejected;
  if (input.content.includes("!ping")) later(1000, () => {
    if (mockState() !== s || s.channels.get(channelId) !== channel) return;
    appendMessage(s, makeMessage(channelId, { content: "Pong! Gateway latency is **42 ms**.", message_reference: { channel_id: channelId, message_id: message.id, fail_if_not_exists: false } }, U.pingu));
  });
  return { status: 200, body: structuredClone(message) };
}

interface CommandValue {
  name: string;
  type: number;
  value?: string | number | boolean;
  options?: CommandValue[];
}

export interface CommandData {
  id: string;
  name: string;
  type: number;
  application_command?: { name_localized?: string | null };
  options?: CommandValue[];
}

export function commandResponse(channelId: string, interactionId: string, nonce: string | undefined, data: CommandData, author: User = U.pingu): void {
  const options = [...(data.options ?? [])];
  const values = new Map<string, string | number | boolean>();
  for (const option of options) {
    if (option.options != null) options.push(...option.options);
    if (option.value != null) values.set(option.name, option.value);
  }
  let content: string;
  if (data.name === "ping") content = "Pong! Gateway latency is **42 ms**.";
  else if (data.name === "echo") {
    content = String(values.get("message") ?? "");
    if (values.get("tone") === "excited") content = `${content.toUpperCase()}!`;
    else if (values.get("tone") === "formal") content = `Message from ${ME.global_name ?? ME.username}: ${content}`;
  } else if (data.name === "tools") {
    const userId = values.get("user");
    if (typeof userId === "string") {
      const user = USERS.get(userId);
      content = user != null ? `**${user.global_name ?? user.username}**\nUsername: ${user.username}\nUser ID: \`${user.id}\`` : "That user is not in this server.";
    } else if (options.some((o) => o.name === "history")) {
      const limit = Number(values.get("limit") ?? 5);
      content = (mockState().messages.get(channelId) ?? []).slice(-limit).map((m) => `**${m.author.global_name ?? m.author.username}:** ${m.content || "[Attachment]"}`).join("\n");
    } else {
      const channel = mockState().channels.get(channelId);
      content = `**#${channel?.name ?? "Direct Messages"}**\nChannel ID: \`${channelId}\``;
      if (values.get("detailed")) content += `\nMessages cached: ${mockState().messages.get(channelId)?.length ?? 0}`;
    }
  } else if (data.name === "world") content = "Started a new world.";
  else if (data.name === "gallery") content = "Community gallery: Mossy Forest, River Crossing, Sunflower Hill.";
  else content = `Unknown command: /${data.name}`;
  const personal = values.get("private") === true;
  const message = makeMessage(channelId, { content, nonce, flags: personal ? MessageFlags.EPHEMERAL : 0 }, author);
  message.type = 20;
  message.application_id = author.id;
  message.interaction = { id: interactionId, type: 2, name: data.name, name_localized: data.application_command?.name_localized, user: ME };
  message.interaction_metadata = { id: interactionId, type: 2, name: data.name, user: ME,
    authorizing_integration_owners: author.id === U.pingu.id ? { "0": message.guild_id ?? "0" } : { "1": ME.id } };
  if (personal) dispatch("MESSAGE_CREATE", message);
  else appendMessage(mockState(), message);
}

export function previewMessage(channelId: string, input: PostMessageInput, id?: string, timestamp?: string): Message {
  const message = makeMessage(channelId, input, ME, id, timestamp);
  if (input.poll != null) {
    const p = input.poll;
    message.poll = {
      question: p.question,
      answers: p.answers.map(({ poll_media: { text, emoji } }, i) => ({
        answer_id: i + 1,
        poll_media: { text, emoji: emoji && { id: emoji.id ?? null, name: emoji.name } },
      })),
      expiry: iso((timestamp == null ? Date.now() : Date.parse(timestamp)) + p.duration * 3_600_000),
      allow_multiselect: p.allow_multiselect,
      layout_type: p.layout_type,
      results: { is_finalized: false, answer_counts: p.answers.map((_answer, i) => ({ id: i + 1, count: 0, me_voted: false })) },
    };
  }
  return message;
}

export function postMessage(channelId: string, input: PostMessageInput): APIResponse {
  if (!mockState().channels.has(channelId)) return { status: 404, body: { code: 10003, message: "Unknown Channel" } };
  const message = previewMessage(channelId, input);
  const error = missingForward(message);
  if (error != null) return error;
  const rejected = acceptMessage(mockState(), message, input, 300);
  return rejected ?? { status: 200, body: message };
}

export function queryOf(q: MessageQuery): Record<string, string[]> {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v != null).map(([k, v]) => [k, [String(v)]]));
}
