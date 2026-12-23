import { entrancePreference } from "@/discord/entrancePreference";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { echoLifetime, echoLimit, namedEffect } from "@/discord/soundEcho";
import { ChannelType, RelationshipType, type Channel, type Message, type VoiceState } from "@/discord/types";
import { isListedConversation } from "@/stores/channel";
import { hasPermission, Permissions } from "@/utils/permissions";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { openCamera } from "@/views/audio/cameraCodec";
import { allowedQuality, ScreenPerk } from "@/views/audio/screenQuality";
import type { CallSpeakers } from "@/views/audio/speaking";
import { gameThreadVoice } from "@/views/audio/threadVoice";
import type { BootInfo, CameraFrame, ScreenInput, ScreenUpdate, StreamInput, StreamRequest, StreamUpdate, VideoInput, VoiceDetails, VoicePeer, VoiceUpdate } from "../types";
import { activeAccount, appCall } from "./app";
import { previewCamera } from "./camera";
import { mockOptions } from "./clientOptions";
import { previewMessage, sendStreamRequest } from "./discord";
import { dispatch, later, on } from "./emitter";
import { Writer } from "./fixtures/kit";
import { GUILDS, stageAgeAllowed, voiceMode, type GuildFixture } from "./fixtures/guilds";
import { ALL_USERS, ME, U } from "./fixtures/users";
import { gatewaySend } from "./gateway";
import { channelPermissions, visibleGuild } from "./permissions";
import { isRecord } from "./rest/core";
import { mockSoundboard } from "./rest/guildSoundboard";
import { drawingMode, privateCalls, soundboardEchoes } from "./snapshot";
import { SESSION_ID } from "./session";
import { mockState, type MockState } from "./state";
import { threadAccess } from "./threadMembers";
import { appendMessage } from "./threadMessages";
import { iso } from "./util";

interface Preview {
  controller: AbortController;
  drain?: () => CameraFrame | undefined;
}

interface Watching {
  ownerId: string;
  sessionId: string;
  started: number;
  preview?: Preview;
}

interface Session {
  id: string;
  mediaSessionId?: string;
  announced?: boolean;
  echoes?: Map<string, { event: Record<string, unknown>; source: string; author: string; sender: string; expires: number }>;
  channelId: string;
  threadParentId?: string | null;
  message?: Message;
  stageId?: string;
  preview?: Preview;
  maxWatch: number;
  recentWatches: Set<number>;
  watching: Map<number, Watching>;
  share: number;
  paused?: boolean;
  clipping?: boolean;
  drawing?: boolean;
  screenAudio?: boolean;
  nextPreview?: number;
  profile?: ScreenInput["profile"];
  verificationId?: string;
  nextSample?: number;
  samples: number;
}

let current: Session | undefined;

function callable(s: MockState, id: string) {
  const user = ALL_USERS.find((u) => u.id === id);
  if (!user || user.bot || user.system) return false;
  const rel = s.relationships.find((r) => r.user_id === id);
  return !rel || (!rel.user_ignored && !rel.is_spam_request &&
    (rel.type === RelationshipType.NONE || rel.type === RelationshipType.FRIEND || rel.type === RelationshipType.IMPLICIT));
}

function peerIds(channel: Channel) {
  const ids = new Set(channel.recipient_ids);
  for (const user of channel.recipients ?? []) ids.add(user.id);
  ids.delete(ME.id);
  return ids;
}

function privateAllowed(s: MockState, channel: Channel, recipientId?: string) {
  if (channel.guild_id != null || !isListedConversation(channel)) return false;
  const ids = peerIds(channel);
  if (channel.type === ChannelType.DM && ids.size !== 1) return false;
  for (const id of ids) if ((recipientId == null || id === recipientId) && callable(s, id)) return true;
  return false;
}

function access(s: MockState, channel: Channel) {
  let permissions: bigint;
  if (channel.type === ChannelType.PUBLIC_THREAD) {
    const post = threadAccess(s, channel);
    if (!post?.canView || !gameThreadVoice(channel, post.parent) || typeof post.metadata.archived !== "boolean" ||
        (post.parent.nsfw && !ME.nsfw_allowed)) return;
    const member = post.guild.members.find((m) => m.user_id === ME.id);
    if (!member || member.pending || post.guild.properties.joined_at === null || ((member.flags ?? 0) & 16) !== 0) return;
    if (post.metadata.archived && (post.metadata.locked || !post.canSend ||
        !hasPermission(post.permissions(post.parent), Permissions.SEND_MESSAGES))) return;
    permissions = post.permissions(post.parent, channel);
  } else if (channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE) {
    permissions = channelPermissions(s)(channel);
  } else {
    if (privateAllowed(s, channel)) return { canSpeak: true, canVideo: true, grants: 0n };
    return;
  }
  if (!hasPermission(permissions, Permissions.VIEW_CHANNEL | Permissions.CONNECT) || (channel.nsfw && !ME.nsfw_allowed)) return;
  const guild = s.guildOf.get(channel.id);
  const canVideo = guild?.properties.afk_channel_id !== channel.id && hasPermission(permissions, Permissions.STREAM);
  const canPriority = hasPermission(permissions, Permissions.PRIORITY_SPEAKER);
  if (channel.type === ChannelType.GUILD_STAGE_VOICE) {
    return { stageId: guild?.stages.get(channel.id)?.id ?? channel.id, canSpeak: stageAgeAllowed(), canVideo, canPriority, grants: permissions };
  }
  return {
    canSpeak: hasPermission(permissions, Permissions.SPEAK),
    canVideo,
    canPriority,
    grants: permissions,
    requiresPTT: !hasPermission(permissions, Permissions.USE_VAD),
  };
}

function activeMessage(s: MockState, id: string) {
  return s.messages.get(id)?.findLast((m) => m.call?.ended_timestamp === null);
}

function startCall(s: MockState, channel: Channel) {
  const message = previewMessage(channel.id, { content: "" });
  message.type = 3;
  message.call = { participants: [ME.id], ended_timestamp: null };
  const messages = s.messages.get(channel.id) ?? [];
  messages.push(message);
  s.messages.set(channel.id, messages);
  channel.last_message_id = message.id;
  dispatch("MESSAGE_CREATE", message);
  dispatch("CALL_CREATE", { channel_id: channel.id, message_id: message.id, region: "rotterdam" });
  return message;
}

function ringPeers(s: MockState, channel: Channel, messageId: string) {
  if (channel.type === ChannelType.GROUP_DM && channel.application_id != null) return;
  const peers = peerIds(channel);
  if (channel.type === ChannelType.DM && !s.relationships.some((r) => peers.has(r.user_id) && r.type === RelationshipType.FRIEND)) return;
  const ongoing_rings: Record<string, object> = {};
  for (const id of peers) if (callable(s, id)) ongoing_rings[id] = {};
  dispatch("CALL_UPDATE", { channel_id: channel.id, message_id: messageId, ongoing_rings });
}

function join(s: MockState, args: unknown[]) {
  const [account, id, intent, referenceId, muted, deafened] = args;
  const boot = appCall("Boot", []) as BootInfo;
  if (account !== ME.id || boot.account?.id !== account || boot.stage !== "connected") throw new Error("Not logged in.");
  if (current || s.privateVoice || GUILDS.some((g) => g.voiceStates.some((v) => v.user_id === ME.id))) {
    throw new Error("Already in a voice call.");
  }
  const channel = typeof id === "string" && s.channels.get(id);
  const permissions = channel && access(s, channel);
  if (!channel || !permissions) throw new Error("Voice channel unavailable.");
  const { stageId } = permissions;
  let message = channel.guild_id ? undefined : activeMessage(s, channel.id);
  const expected = stageId ? "stage" : channel.guild_id ? "join" : !message ? "start" : s.rings.has(channel.id) ? "accept" : "join";
  const silent = expected === "start" && intent === "startSilent";
  if ((!silent && intent !== expected) || referenceId !== (stageId ?? message?.id ?? "0")) throw new Error("Call has changed.");
  const flags = { self_deaf: !!deafened, self_mute: !!muted || !!deafened, self_video: false };
  if (channel.guild_id) {
    const guild = s.guildOf.get(channel.id);
    if (!guild) throw new Error("Voice channel unavailable.");
    const occupants = guild.voiceStates.filter((v) => v.channel_id === channel.id);
    if (voiceChannelFull(guild.properties, channel, occupants, permissions.grants)) throw new Error("Voice channel full.");
    gatewaySend(4, { guild_id: channel.guild_id, channel_id: channel.id, ...flags });
  } else {
    message ??= startCall(s, channel);
    if (s.rings.delete(channel.id)) dispatch("CALL_UPDATE", { channel_id: channel.id, ongoing_rings: {} });
    if (message.call && !message.call.participants.includes(ME.id)) {
      message.call.participants.push(ME.id);
      dispatch("MESSAGE_UPDATE", message);
    }
    const voice: VoiceState = {
      channel_id: channel.id, user_id: ME.id, session_id: SESSION_ID, ...flags,
      mute: false, deaf: false, suppress: false, request_to_speak_timestamp: null,
    };
    s.privateVoice = voice;
    dispatch("VOICE_STATE_UPDATE", voice);
    if (intent === "start") ringPeers(s, channel, message.id);
  }
  const verificationId = stageId || voiceMode === "securing" ? undefined : crypto.randomUUID();
  const threadParentId = channel.type === ChannelType.PUBLIC_THREAD ? channel.parent_id : undefined;
  current = {
    id: crypto.randomUUID(), channelId: channel.id, threadParentId, message, stageId, verificationId, samples: 0, share: 0,
    maxWatch: 0, recentWatches: new Set(), watching: new Map(),
  };
  if (channel.type === ChannelType.GUILD_VOICE && voiceMode !== "securing") current.mediaSessionId = crypto.randomUUID();
  if (voiceMode === "chat" && channel.guild_id) {
    const session = current;
    const writer = new Writer(channel.id, s.guildOf.get(channel.id) ?? null);
    ["Can everyone hear me?", "Yes, loud and clear.", `<@${ME.id}> Can you see my **slides**?`, "I'll post the notes after the call."].forEach((text, i) => {
      later(1250 * (i + 1), () => {
        if (current !== session || mockState() !== s || !membership(s, session)) return;
        appendMessage(s, writer.say(0, i % 2 ? "ada" : "nova", text));
      });
    });
  }
  return current.id;
}

function membership(s: MockState, session: Session) {
  const voice = session.message ? s.privateVoice : s.guildOf.get(session.channelId)?.voiceStates.find((v) => v.user_id === ME.id);
  if (voice?.user_id === ME.id && voice.channel_id === session.channelId && voice.session_id === SESSION_ID) return voice;
}

export function matchesVoiceReport(state: MockState, channelId: string, media: unknown) {
  return current?.channelId === channelId && !!current.mediaSessionId && current.mediaSessionId === media && !!membership(state, current);
}

function updateSelfVoice(voice: VoiceState, mute: boolean, deaf: boolean, camera: boolean) {
  if (voice.self_mute === mute && voice.self_deaf === deaf && voice.self_video === camera) return;
  voice.self_mute = mute;
  voice.self_deaf = deaf;
  voice.self_video = camera;
  dispatch("VOICE_STATE_UPDATE", voice);
}

function setSharing(voice: VoiceState, active: boolean) {
  if (!!voice.self_stream === active) return;
  voice.self_stream = active;
  dispatch("VOICE_STATE_UPDATE", voice);
}

function leave(s: MockState, session: Session) {
  current = undefined;
  session.preview?.controller.abort();
  for (const stream of session.watching.values()) stream.preview?.controller.abort();
  session.watching.clear();
  const voice = membership(s, session);
  if (!voice) return;
  setSharing(voice, false);
  if (voice.guild_id) return gatewaySend(4, { guild_id: voice.guild_id, channel_id: null });
  delete s.privateVoice;
  dispatch("VOICE_STATE_UPDATE", { ...voice, channel_id: null });
  const { message, channelId } = session;
  if (message?.call && message === activeMessage(s, channelId) && message.call.participants.length === 1) {
    message.call.ended_timestamp = iso(Date.now());
    dispatch("MESSAGE_UPDATE", message);
    dispatch("CALL_DELETE", { channel_id: channelId });
  }
}

export function disconnectStage(guild: GuildFixture, channelId: string) {
  if (current?.channelId === channelId) leave(mockState(), current);
  const previous = guild.voiceStates;
  guild.voiceStates = previous.filter((v) => v.channel_id !== channelId);
  for (const voice of previous) {
    if (voice.channel_id === channelId) dispatch("VOICE_STATE_UPDATE", { ...voice, channel_id: null });
  }
}

on("discord:connection", (event) => {
  if (current && event && typeof event === "object" && "state" in event && event.state === "logged-out") {
    leave(mockState(), current);
  }
});

function echoParticipant(s: MockState, channelId: string, user: string) {
  const rel = s.relationships.find((r) => r.user_id === user);
  return !rel?.user_ignored && rel?.type !== RelationshipType.BLOCKED &&
    s.guildOf.get(channelId)?.voiceStates.some((v) => v.user_id === user && v.channel_id === channelId);
}

on("discord:dispatch", (event) => {
  if (!current?.verificationId || !soundboardEchoes || !isRecord(event) || event.t !== "VOICE_CHANNEL_EFFECT_SEND" || !isRecord(event.d)) return;
  const data = event.d;
  const channelId = current.channelId;
  const s = mockState();
  const guild = s.guildOf.get(channelId);
  if (guild?.key !== "lounge" || data.guild_id !== guild.id || data.channel_id !== channelId || !membership(s, current)) return;
  const author = data.author_id ?? data.user_id;
  if (typeof author !== "string" || typeof data.user_id !== "string" ||
      !echoParticipant(s, channelId, author) || !echoParticipant(s, channelId, data.user_id)) return;
  const sound = namedEffect(data);
  if (!sound) return;
  const echoes = current.echoes ??= new Map();
  const now = Date.now();
  for (const [id, item] of echoes) if (item.expires <= now) echoes.delete(id);
  const previous = echoes.get(sound.sound_id);
  if (previous && previous.source !== sound.guild_id) return;
  if (!previous && echoes.size >= echoLimit) echoes.delete(echoes.keys().next().value);
  echoes.set(sound.sound_id, { event: data, source: sound.guild_id, author, sender: data.user_id, expires: now + echoLifetime });
});

function sendEcho(s: MockState, session: Session, voice: VoiceState, grants: bigint, args: unknown[]) {
  const [, source, id] = args;
  const receipt = typeof id === "string" ? session.echoes?.get(id) : undefined;
  if (!activeAccount(ME.id) || !receipt || receipt.expires <= Date.now() || receipt.source !== source || voice.self_deaf ||
      !hasPermission(grants, Permissions.USE_SOUNDBOARD) || !echoParticipant(s, session.channelId, receipt.author) ||
      !echoParticipant(s, session.channelId, receipt.sender)) throw new Error("Soundboard echo unavailable.");
  dispatch("VOICE_CHANNEL_EFFECT_SEND", { ...receipt.event, user_id: ME.id, author_id: receipt.author, is_echo: true });
}

function sendSound(state: MockState, session: Session, channel: Channel, voice: VoiceState, permissions: bigint, input: unknown) {
  if (session.stageId || voice.self_deaf || voiceMode === "securing" || !isRecord(input)) throw new Error("Soundboard unavailable.");
  const sound = mockSoundboard(state).get(String(input.sound_id))?.sound;
  if (!sound || sound.available === false || sound.guild_id !== (input.source_guild_id ?? "0")) throw new Error("Unknown sound.");
  const external = sound.guild_id !== "0" && sound.guild_id !== channel.guild_id;
  if (sound.guild_id !== "0") {
    const member = visibleGuild(sound.guild_id)?.members.find((m) => m.user_id === ME.id);
    if (!member || member.pending || (external && !hasNitroPerk(ME, 4))) throw new Error("Unavailable sound.");
  }
  const required = Permissions.USE_SOUNDBOARD | (external ? Permissions.USE_EXTERNAL_SOUNDS : 0n);
  if (channel.guild_id && !hasPermission(permissions, required)) throw new Error("Missing Permissions");
  dispatch("VOICE_CHANNEL_EFFECT_SEND", {
    channel_id: channel.id, guild_id: channel.guild_id, user_id: ME.id, sound_id: sound.sound_id,
    sound_volume: sound.volume, source_guild_id: input.source_guild_id, name: sound.name,
    emoji: sound.emoji_name ? { id: sound.emoji_id ?? null, name: sound.emoji_name } : undefined,
    ...(input.entrance ? { animation_type: 0, animation_id: 10 } : {}),
  });
}

export function previewSpeech(speakers: CallSpeakers, send: boolean, priority = false) {
  if (voiceMode !== "speaking" && voiceMode !== "stage-speaking" && voiceMode !== "priority") return;
  const peer = voiceMode === "stage-speaking" ? U.nova.id : U.kai.id;
  const sessionId = speakers.sessionId(peer);
  if (sessionId) speakers.played(peer, sessionId, voiceMode === "priority");
  if (send) speakers.sent(priority);
}

const pings = [34, 41, 28, 62, 45, 37, 31, 26];

function sample(session: Session): VoiceDetails | undefined {
  const now = performance.now();
  if (voiceMode === "securing" || (session.nextSample != null && now < session.nextSample)) return;
  const index = session.samples++;
  session.nextSample = now + 5000;
  const degraded = voiceMode === "quality";
  return {
    reset: index === 0,
    verificationId: session.verificationId,
    pingMs: degraded ? 280 + pings[index % pings.length] : pings[index % pings.length],
    lossPercent: degraded ? 12.5 : undefined,
  };
}

function stageSpeaker(voice: VoiceState) {
  return !voice.suppress && voice.request_to_speak_timestamp == null;
}

function startPreview(): Preview {
  const controller = new AbortController();
  const preview: Preview = { controller };
  const failed = (error: unknown) => {
    if (!controller.signal.aborted) console.warn("Video preview unavailable", error);
    controller.abort();
  };
  void openCamera(controller.signal, failed, previewCamera).then((camera) => {
    preview.drain = () => camera.drain();
  }, failed);
  return preview;
}

function previewBatch(source: { preview?: Preview }, available: boolean, userId: string, sink?: StreamInput["sink"]) {
  const video: NonNullable<VoiceUpdate["video"]> = { available, quality: available ? 100 : 0 };
  if (sink) {
    const preview = source.preview ??= startPreview();
    const frame = preview.drain?.();
    if (frame) video.frames = [{ ...frame, userId, sinkId: sink.id }];
  } else if (source.preview) {
    source.preview.controller.abort();
    source.preview = undefined;
  }
  return video;
}

const watchWindow = 64;

function claimWatch(session: Session, watch: number) {
  if (!Number.isSafeInteger(watch) || watch <= 0 || watch <= session.maxWatch - watchWindow || session.recentWatches.has(watch)) return false;
  if (watch > session.maxWatch) {
    session.maxWatch = watch;
    for (const id of session.recentWatches) if (id <= watch - watchWindow) session.recentWatches.delete(id);
  }
  session.recentWatches.add(watch);
  return true;
}

function stopWatching(session: Session, watch: number) {
  const stream = session.watching.get(watch);
  if (!stream) {
    claimWatch(session, watch);
    return;
  }
  session.watching.delete(watch);
  stream.preview?.controller.abort();
}

function matchesShare(session: Session, owner: VoiceState, sessionId: string) {
  return owner.self_stream && owner.channel_id === session.channelId && owner.session_id === sessionId &&
    (!session.stageId || stageSpeaker(owner));
}

on("discord:dispatch", (event) => {
  const session = current;
  if (!session?.watching.size || !isRecord(event) || event.t !== "VOICE_STATE_UPDATE") return;
  const owner = event.d as VoiceState;
  if (owner.user_id === ME.id || owner.guild_id !== mockState().guildOf.get(session.channelId)?.id) return;
  for (const [watch, stream] of session.watching) {
    if (stream.ownerId === owner.user_id && !matchesShare(session, owner, stream.sessionId)) stopWatching(session, watch);
  }
});

function exchangeStream(s: MockState, session: Session, channel: Channel, input: StreamInput): StreamUpdate {
  const { watch, ownerId, sessionId, sink } = input;
  let stream = session.watching.get(watch);
  const starting = !stream;
  if (stream) {
    if (stream.ownerId !== ownerId || stream.sessionId !== sessionId) return { phase: "ended" };
  } else {
    if (!claimWatch(session, watch)) return { phase: "ended" };
    if (session.message && !privateCalls(s).cached_call_voice_states.some((v) =>
      v.user_id === ownerId && matchesShare(session, v, sessionId))) return { phase: "ended" };
  }
  const owner = s.guildOf.get(channel.id)?.voiceStates.find((v) => v.user_id === ownerId);
  const sharing = session.message
    ? session.message.call?.participants.includes(ownerId) && privateAllowed(s, channel, ownerId)
    : owner && matchesShare(session, owner, sessionId) && !s.relationships.some((r) =>
        r.user_id === ownerId && (r.type === RelationshipType.BLOCKED || r.user_ignored));
  if (!sharing || ownerId === ME.id) {
    if (stream) stopWatching(session, watch);
    return { phase: "ended" };
  }
  if (!stream) {
    for (const [id, previous] of session.watching) {
      if (previous.ownerId !== ownerId) continue;
      if (id > watch) return { phase: "ended" };
      stopWatching(session, id);
      break;
    }
    stream = { ownerId, sessionId, started: performance.now() };
    session.watching.set(watch, stream);
  }
  if (voiceMode === "securing") return { phase: "securing" };
  if (voiceMode === "stream-unavailable") return { phase: "connecting", reconnecting: true };
  if (voiceMode === "stream-full" || voiceMode === "stream-limited" || voiceMode === "stream-denied" || voiceMode === "stream-ended") {
    stopWatching(session, watch);
    const reason = voiceMode === "stream-full" ? "full" : voiceMode === "stream-limited" ? "limited" : voiceMode === "stream-denied" ? "failed" : "closed";
    return { phase: "ended", reason };
  }
  const paused = voiceMode === "stream" && (performance.now() - stream.started) % 11000 >= 8000;
  const viewerIds = starting ? mockSpectators(channel.id, ownerId) : undefined;
  const available = !!drawingMode && !session.stageId && !session.message && !paused && !!sink?.pixels;
  return { phase: "connected", paused, viewerIds, video: previewBatch(stream, false, ownerId, paused ? undefined : sink),
    drawing: available && input.drawing ? ownerId === U.lena.id ? { status: "blocked" } : { status: "ready", epoch: watch } : undefined };
}

function mockSpectators(channelId: string, owner: string) {
  if (voiceMode !== "spectators" && voiceMode !== "multistream") return owner === ME.id ? undefined : [ME.id];
  return mockState().guildOf.get(channelId)?.voiceStates.filter((v) =>
    v.channel_id === channelId && v.user_id !== owner).map((v) => v.user_id);
}

function screenPerks(guild?: GuildFixture) {
  const tier = guild?.properties.premium_tier ?? 0;
  if (ME.premium_type === 2 || mockOptions?.streamUnlocked) return ScreenPerk.HD | ScreenPerk.FPS60 | ScreenPerk.Source;
  if (ME.premium_type === 1 || tier >= 2) return ScreenPerk.HD | ScreenPerk.FPS60;
  return tier === 1 ? ScreenPerk.FPS60 : 0;
}

function exchangeScreen(session: Session, voice: VoiceState, allowed: boolean, { share, paused, audio, profile, previews, thumbnail, drawing }: ScreenInput): ScreenUpdate {
  if (!Number.isSafeInteger(share) || share <= 0 || share < session.share || (share === session.share && !voice.self_stream)) {
    return { phase: "ended", quality: 0 };
  }
  const starting = share > session.share;
  if (starting) {
    session.clipping = false;
    session.screenAudio = audio;
    session.profile = profile;
    session.nextPreview = previews ? performance.now() + 500 : undefined;
  }
  session.share = share;
  const changed = profile && (profile.resolution !== session.profile?.resolution || profile.fps !== session.profile.fps ||
    profile.width !== session.profile.width || profile.height !== session.profile.height);
  if (!allowed || (starting && paused) || changed || (audio && !session.screenAudio)) {
    setSharing(voice, false);
    return { phase: "ended", quality: 0 };
  }
  session.paused = paused;
  if (paused) session.clipping = false;
  setSharing(voice, true);
  const viewerIds = starting ? mockSpectators(session.channelId, ME.id) : undefined;
  if (!previews) session.nextPreview = undefined;
  if (session.nextPreview !== undefined && thumbnail && !paused) session.nextPreview = performance.now() + 300_000;
  const requestPreview = !paused && session.nextPreview !== undefined && performance.now() >= session.nextPreview;
  if (requestPreview) session.nextPreview = performance.now() + 60_000;
  return { phase: "connected", quality: paused ? 0 : 100, viewerIds, requestPreview: requestPreview || undefined,
    drawing: session.drawing && drawing && !paused ? { status: "ready", epoch: share } : undefined };
}

function stageMedia(guild: GuildFixture, session: Session, canVideo: boolean) {
  const max = guild.properties.max_stage_video_channel_users ?? 0;
  let occupants = 0, cameras = 0;
  let nova = false, sharing = false;
  for (const voice of guild.voiceStates) {
    if (voice.channel_id !== session.channelId) continue;
    occupants++;
    if (voice.user_id === ME.id) continue;
    if (voice.self_stream) sharing = true;
    if (!voice.self_video || !stageSpeaker(voice)) continue;
    cameras++;
    if (voice.user_id === U.nova.id) nova = true;
  }
  const available = canVideo && max > 0 && occupants <= max;
  return { canShare: available && !sharing, canCamera: available && cameras < 5, nova };
}

function cameraBatch(guild: GuildFixture | undefined, session: Session, canVideo: boolean, input: VideoInput | null): VoiceUpdate["video"] {
  const max = guild?.properties.max_video_channel_users;
  const full = max && guild && guild.voiceStates.filter((v) => v.channel_id === session.channelId).length > max;
  const available = canVideo && !full;
  const picture = available && input?.camera && input.frame;
  const video: VoiceUpdate["video"] = { available, quality: available ? 100 : 0 };
  if (picture && input.sinks) {
    video.frames = Object.entries(input.sinks).map(([userId, sink]) => ({ ...picture, userId, sinkId: sink.id }));
  }
  return video;
}

export function previewCapture(call: unknown, share: unknown, enabled?: boolean) {
  if (!current || current.id !== call || current.share !== share || current.stageId || !current.profile) return false;
  const live = !current.paused && ME.premium_type === 2 && membership(mockState(), current)?.self_stream === true;
  if (enabled !== undefined) current.clipping = live && enabled;
  return live && current.clipping === true;
}

export function previewAskToStream([account, session, id, request]: unknown[]) {
  const req = request as StreamRequest;
  const s = mockState(), channel = s.channels.get(req.channelId);
  const permissions = channel && access(s, channel);
  if (!current || current.id !== id || !channel || current.channelId !== channel.id || !activeAccount(account) || session !== SESSION_ID ||
      !membership(s, current) || !permissions || permissions.stageId || current.stageId) throw new Error("Voice session ended.");
  const guild = s.guildOf.get(channel.id);
  const peers = guild?.voiceStates ?? privateCalls(s).cached_call_voice_states;
  const peer = peers.find(v => v.user_id === req.userId && v.channel_id === channel.id);
  const parent = current.threadParentId && s.channels.get(current.threadParentId);
  if (!peer || peer.user_id === ME.id || peer.self_stream || peer.session_id !== req.voiceSessionId ||
      (guild ? !hasPermission(permissions.grants, Permissions.SEND_MESSAGES) ||
        !hasPermission(channelPermissions(s)(parent || channel, parent ? channel : undefined, peer.user_id), Permissions.STREAM)
        : !privateAllowed(s, channel, peer.user_id))) throw new Error("Cannot request a stream in this call.");
  return sendStreamRequest(req);
}

function announce(s: MockState, session: Session, channel: Channel, voice: VoiceState, grants: bigint, args: unknown[]) {
  const prefs = s.settings.guilds;
  const choice = channel.guild_id && isRecord(prefs) ? entrancePreference(prefs.guilds, channel.guild_id) : undefined;
  if (!choice || choice.guildId !== args[1] || choice.soundId !== args[2] || !hasNitroPerk(ME, 19) || voice.self_stream || session.announced || session.stageId) {
    throw new Error("Entrance sound unavailable.");
  }
  session.announced = true;
  sendSound(s, session, channel, voice, grants, { entrance: true, sound_id: choice.soundId, source_guild_id: choice.guildId === "0" ? undefined : choice.guildId });
}

function stopShare(s: MockState, id: unknown, share: unknown) {
  if (!current || current.id !== id || typeof share !== "number" || !Number.isSafeInteger(share) || share <= 0 || share < current.share) return;
  current.share = share;
  const voice = membership(s, current);
  if (voice) setSharing(voice, false);
}

const peerKey = (id: string) => btoa(`preview-voice-key-${id}`);

function securePeers(s: MockState, session: Session) {
  const peers: Record<string, VoicePeer> = {};
  const states = session.message ? privateCalls(s).cached_call_voice_states : s.guildOf.get(session.channelId)?.voiceStates ?? [];
  for (const { user_id: id, channel_id: channel } of states) {
    if (id !== ME.id && channel === session.channelId) peers[id] = { key: peerKey(id), mismatch: voiceMode === "mismatch" || undefined };
  }
  return peers;
}

function secureCall(s: MockState, session: Session, method: string, args: unknown[]) {
  if (!session.verificationId) throw new Error("Voice call is not end-to-end encrypted.");
  const peers = securePeers(s, session);
  if (method === "VoicePeers") return peers;
  const [, id, key] = args;
  if (method === "StreamPrivacyCode") {
    if (![...session.watching.values()].some((stream) => stream.ownerId === id)) throw new Error("Stream privacy code unavailable.");
    return "000011234523456345674567856789";
  }
  if (typeof id !== "string" || peers[id]?.key !== key) throw new Error("Voice identity changed.");
  return id.repeat(3).padEnd(45, "7").slice(0, 45);
}

const steps = ["awaiting", "authenticating", "media", "disconnected", "noRoute"] as const;

function connectedSession(s: MockState, id: unknown) {
  if (!current || current.id !== id) throw new Error("Voice session ended.");
  const session = current;
  const channel = s.channels.get(session.channelId);
  const permissions = channel && access(s, channel);
  const voice = membership(s, session);
  if (session.stageId === session.channelId && permissions?.stageId) session.stageId = permissions.stageId;
  if (!channel || !permissions || !voice || permissions.stageId !== session.stageId || voiceMode === "failed" ||
    (channel.type === ChannelType.PUBLIC_THREAD ? channel.parent_id : undefined) !== session.threadParentId ||
    (session.message && (session.message !== activeMessage(s, session.channelId) || !session.message.call?.participants.includes(ME.id)))) {
    leave(s, session);
    throw new Error("Voice connection failed.");
  }
  return { session, channel, permissions, voice };
}

export function voiceCall(method: string, args: unknown[]): unknown {
  const s = mockState();
  if (method === "JoinVoice") return join(s, args);
  if (method === "ForgetVoiceKey") return;
  if (method === "UseVoiceKey") {
    if (voiceMode === "key-failed") throw new Error("The voice key could not be read.");
    return { key: btoa(`device-key-of-${ME.id}`), signature: btoa("signature") };
  }
  const [id, muted, deafened] = args;
  if (method === "SetVoicePriority") return;
  if (method === "LeaveVoice") {
    if (current && current.id === id) leave(s, current);
    return;
  }
  if (method === "StopWatching") {
    const watch = args[1];
    if (current && current.id === id && typeof watch === "number") stopWatching(current, watch);
    return;
  }
  if (method === "StopSharing") return stopShare(s, id, args[1]);
  const { session, channel, permissions, voice } = connectedSession(s, id);
  if (method === "ExchangeStream") return exchangeStream(s, session, channel, args[1] as StreamInput);
  const speaker = !session.stageId || stageSpeaker(voice);
  const canSpeak = permissions.canSpeak && !voice.mute && !voice.deaf && !voice.suppress && speaker;
  if (method === "VoicePeers" || method === "VoicePeerCode" || method === "StreamPrivacyCode") return secureCall(s, session, method, args);
  if (method === "VoicePrivacyCode") {
    if (!session.verificationId || args[1] !== session.verificationId) throw new Error("Voice privacy code unavailable.");
    return "000011234523456345674567856789";
  }
  if (method === "SendVoiceSound" || method === "PlayEntranceSound" || method === "SendSoundboardEcho") {
    if (!canSpeak) throw new Error("Missing Permissions");
    if (method === "SendSoundboardEcho") return sendEcho(s, session, voice, permissions.grants, args);
    if (method === "PlayEntranceSound") return announce(s, session, channel, voice, permissions.grants, args);
    return sendSound(s, session, channel, voice, permissions.grants, args[1]);
  }
  if (method !== "ExchangeVoice" && method !== "ExchangeScreen") throw new Error("Unknown voice action.");
  const step = steps.find((name) => voiceMode === `step-${name}`);
  if (step && method === "ExchangeVoice") return { phase: "connecting", step, canSpeak, canHear: !voice.deaf, requiresPTT: false };
  const guild = s.guildOf.get(channel.id);
  const canVideo = permissions.canVideo && voiceMode !== "securing" && (!session.stageId || canSpeak);
  const stage = session.stageId && guild ? stageMedia(guild, session, canVideo) : undefined;
  const canShare = stage?.canShare ?? canVideo;
  const perks = screenPerks(guild);
  if (method === "ExchangeScreen") {
    const input = args[1] as ScreenInput;
    const first = input.share > session.share;
    const profile = first ? input.profile : session.profile;
    const allowed = canShare && (!(first ? input.audio : session.screenAudio) || canSpeak) && !!profile && allowedQuality(profile, perks);
    return exchangeScreen(session, voice, allowed, input);
  }
  if (!canShare || (session.screenAudio && !canSpeak) || (session.profile && !allowedQuality(session.profile, perks))) setSharing(voice, false);
  const mute = !!muted || !!deafened || (!!session.stageId && !canSpeak);
  const input = args[5] as VideoInput | null;
  const drawingAvailable = !!drawingMode && !session.stageId && guild?.key === "lounge";
  session.drawing = drawingAvailable && input?.allowDrawing;
  const video = stage
    ? previewBatch(session, stage.canCamera, U.nova.id, stage.nova ? input?.sinks?.[U.nova.id] : undefined)
    : cameraBatch(guild, session, canVideo, input);
  updateSelfVoice(voice, mute, !!deafened, !!video?.available && !!input?.camera);
  const clipsEnabled = voiceMode === "clips" && !session.stageId &&
    guild?.voiceStates.some((v) => v.channel_id === channel.id && v.user_id === U.kai.id);
  return {
    phase: voiceMode === "securing" ? "securing" : "connected",
    mediaSessionId: session.mediaSessionId,
    clipsEnabled,
    clipsMayRecord: clipsEnabled && isRecord(s.settings.clips) && s.settings.clips.allowVoiceRecording === true,
    details: sample(session),
    video,
    canSpeak,
    canShare,
    screenPerks: canShare ? perks : undefined,
    drawingAvailable: drawingAvailable || undefined,
    canHear: !voice.deaf,
    canPriority: canSpeak && !!permissions.canPriority,
    requiresPTT: permissions.requiresPTT ?? false,
  };
}
