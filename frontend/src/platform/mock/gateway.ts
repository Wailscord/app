import { ChannelType, type Channel, type SoundboardSound } from "@/discord/types";
import { isThread } from "@/stores/channel";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions, hasPermission, parsePermissions } from "@/utils/permissions";
import { compareIds } from "@/utils/snowflake";
import { locationPath } from "./app";
import { consoleCommand } from "./console";
import { dispatch, later } from "./emitter";
import { busyChannelInterval, nextBusyMessage } from "./fixtures/busyChannel";
import { G, GUILDS, voiceMode, type GuildFixture } from "./fixtures/guilds";
import { messageMember } from "./fixtures/kit";
import { ALL_USERS, ME } from "./fixtures/users";
import { buildMemberListUpdate, buildMembersChunk, buildThreadMemberListUpdate, presenceOf } from "./memberList";
import { channelPermissions } from "./permissions";
import { mockSoundboard } from "./rest/guildSoundboard";
import { SESSION_ID } from "./session";
import { mockState } from "./state";
import { threadParticipants } from "./threadMembers";
import { appendMessage } from "./threadMessages";
import { iso, pick, rng } from "./util";

interface Subscription {
  channels?: Record<string, [number, number][]>;
  members?: string[];
  threads?: boolean;
  thread_member_lists?: string[];
}

interface GatewayData {
  payload?: { type: string; self_mute?: boolean; self_deaf?: boolean };
  subscriptions?: Record<string, Subscription>;
  guild_id?: string | string[];
  guild_ids?: string[];
  user_ids?: string[];
  nonce?: string;
  query?: string;
  limit?: number;
  presences?: boolean;
  status?: string;
  activities?: unknown[];
  channel_id?: string | null;
  channel_ids?: string[];
  threads?: { thread_id: string; ack_message_id: string | null }[];
  self_mute?: boolean;
  self_deaf?: boolean;
  self_video?: boolean;
  fields?: string[];
}

export function listId(g: GuildFixture, channel: Channel | undefined): string {
  if (typeof channel?.member_list_id === "string") return channel.member_list_id;
  const everyone = g.roles.find((r) => r.id === g.id);
  const ow = channel?.permission_overwrites ?? [];
  if (everyone != null && hasPermission(parsePermissions(everyone.permissions), Permissions.VIEW_CHANNEL) && !ow.some((o) => hasPermission(parsePermissions(o.deny), Permissions.VIEW_CHANNEL))) return "everyone";
  const parts: string[] = [];
  for (const o of ow) {
    if (hasPermission(parsePermissions(o.allow), Permissions.VIEW_CHANNEL)) parts.push(`allow:${o.id}`);
    else if (hasPermission(parsePermissions(o.deny), Permissions.VIEW_CHANNEL)) parts.push(`deny:${o.id}`);
  }
  return String(murmurhash3(parts.sort().join(",")));
}

function subscribeMemberLists(guild: GuildFixture, channels: NonNullable<Subscription["channels"]>) {
  const state = mockState();
  const refresh = () => {
    if (mockState() !== state || state.refreshMemberLists.get(guild.id) !== refresh) return;
    const permissions = channelPermissions(state);
    for (const [cid, ranges] of Object.entries(channels)) {
      let channel = state.channels.get(cid);
      if (!channel || channel.guild_id !== guild.id) continue;
      if (isThread(channel)) {
        if (channel.type !== ChannelType.ANNOUNCEMENT_THREAD || !channel.parent_id) continue;
        channel = state.channels.get(channel.parent_id);
      }
      if (!channel || state.guildOf.get(channel.id) !== guild || isThread(channel) || !hasPermission(permissions(channel), Permissions.VIEW_CHANNEL)) continue;
      dispatch("GUILD_MEMBER_LIST_UPDATE", buildMemberListUpdate(guild, listId(guild, channel), channel, ranges));
    }
  };
  state.refreshMemberLists.set(guild.id, refresh);
  later(60, refresh);
}

function subscriptions(d: GatewayData): void {
  const s = mockState();
  for (const [gid, sub] of Object.entries(d.subscriptions ?? {})) {
    const guild = GUILDS.find((g) => g.id === gid);
    if (guild == null) continue;
    if (sub.channels) subscribeMemberLists(guild, sub.channels);
    for (const id of new Set(sub.thread_member_lists ?? [])) {
      later(60, () => {
        if (mockState() !== s) return;
        const thread = s.channels.get(id);
        if (!thread || s.guildOf.get(id) !== guild || thread.guild_id !== gid || !isThread(thread) ||
          thread.type === ChannelType.ANNOUNCEMENT_THREAD || thread.type === ChannelType.MEDIA_THREAD || thread.thread_metadata?.archived) return;
        const parent = thread.parent_id != null ? s.channels.get(thread.parent_id) : undefined;
        if (!parent || s.guildOf.get(parent.id) !== guild || parent.guild_id !== gid || isThread(parent) ||
          !hasPermission(channelPermissions(s)(parent, thread), Permissions.VIEW_CHANNEL)) return;
        dispatch("THREAD_MEMBER_LIST_UPDATE", buildThreadMemberListUpdate(guild, thread, threadParticipants(s, thread)));
      });
    }
    if (sub.members?.length) later(50, () => dispatch("GUILD_MEMBERS_CHUNK", buildMembersChunk(guild, sub.members ?? [])));
    if (sub.threads) later(70, () => dispatch("THREAD_LIST_SYNC", { guild_id: gid, threads: guild.threads, members: guild.threads.filter((c) => c.member != null).map((c) => ({ id: c.id, user_id: ME.id, ...c.member })) }));
  }
}

function members(d: GatewayData): void {
  const gids = typeof d.guild_id === "string" ? [d.guild_id] : d.guild_id ?? [];
  for (const gid of gids) {
    const guild = GUILDS.find((g) => g.id === gid);
    if (guild == null) continue;
    const ids = d.user_ids ?? guild.members.flatMap((m) => m.user_id != null && ALL_USERS.find((u) => u.id === m.user_id)?.username.toLowerCase().startsWith((d.query ?? "").toLowerCase()) ? [m.user_id] : []).slice(0, d.limit || guild.members.length);
    const chunk = buildMembersChunk(guild, ids, d.nonce);
    if (d.presences) chunk.presences = ids.map((id) => { const p = presenceOf(id); return { user: { id }, ...p }; });
    later(50, () => dispatch("GUILD_MEMBERS_CHUNK", chunk));
  }
}

function channelInfo(d: GatewayData): void {
  const guild = GUILDS.find((g) => g.id === d.guild_id);
  if (!guild) return;
  const status = d.fields?.includes("status");
  const start = d.fields?.includes("voice_start_time");
  const permissions = channelPermissions(mockState());
  const channels = [];
  for (const channel of guild.channels) {
    if (channel.type !== ChannelType.GUILD_VOICE || !hasPermission(permissions(channel), Permissions.VIEW_CHANNEL)) continue;
    channels.push({
      id: channel.id,
      ...(status && { status: channel.status ?? null }),
      ...(start && { voice_start_time: channel.voice_start_time ?? null }),
    });
  }
  dispatch("CHANNEL_INFO", { guild_id: guild.id, channels });
}

export function gatewaySend(op: number, data: unknown): void {
  const d = data as GatewayData;
  if (op === 37) return subscriptions(d);
  if (op === 43) return channelInfo(d);
  if (op === 8) return members(d);
  if (op === 3) dispatch("SESSIONS_REPLACE", [{ session_id: "mock", status: d.status ?? "online", activities: d.activities ?? [], active: true, client_info: { client: "desktop", os: "osx", version: 0 } }]);
  if (op === 4) {
    const guild = GUILDS.find((g) => g.id === d.guild_id);
    if (guild == null) return;
    const member = messageMember(guild, ME.id);
    const channelId = d.channel_id;
    const stage = channelId != null && mockState().channels.get(channelId)?.type === ChannelType.GUILD_STAGE_VOICE;
    if (stage && !guild.stages.has(channelId)) return;
    const invited = stage && voiceMode === "stage-invited";
    const state = {
      guild_id: guild.id, channel_id: d.channel_id ?? null, user_id: ME.id,
      member: member != null ? { ...member, user: ME } : undefined, session_id: SESSION_ID,
      deaf: false, mute: false, self_deaf: d.self_deaf ?? false, self_mute: stage || !!d.self_mute, self_video: d.self_video ?? false,
      suppress: stage && !invited, request_to_speak_timestamp: invited ? iso(Date.now()) : null,
    };
    guild.voiceStates = guild.voiceStates.filter((v) => v.user_id !== ME.id);
    if (state.channel_id != null) guild.voiceStates.push(state);
    dispatch("VOICE_STATE_UPDATE", state);
  }
  if (op === 29 && d.payload) consoleCommand(d.payload);
  if (op === 28) {
    const messages = mockState().messages;
    dispatch("FORUM_UNREADS", { guild_id: d.guild_id, channel_id: d.channel_id, permission_denied: false,
      threads: (d.threads ?? []).map(({ thread_id, ack_message_id }) => ({ thread_id, missing: !messages.has(thread_id),
        count: messages.get(thread_id)?.filter((m) => m.id !== thread_id && compareIds(m.id, ack_message_id) > 0).length ?? null })) });
  }
  if (op === 31) {
    const board = mockSoundboard(mockState());
    for (const guildId of d.guild_ids ?? []) {
      const sounds: SoundboardSound[] = [];
      for (const { sound } of board.values()) if (sound.guild_id === guildId) sounds.push(sound);
      dispatch("SOUNDBOARD_SOUNDS", { guild_id: guildId, soundboard_sounds: sounds });
    }
  }
  if (op === 34) dispatch("LAST_MESSAGES", { guild_id: d.guild_id, messages: (d.channel_ids ?? []).flatMap((id) => mockState().messages.get(id)?.at(-1) ?? []) });
  if (op === 39) dispatch("CHANNEL_MEMBER_COUNT_UPDATE", { guild_id: d.guild_id, channel_id: d.channel_id, count: GUILDS.find((g) => g.id === d.guild_id)?.memberCount ?? 0 });
}

let busyTimer: ReturnType<typeof setInterval> | undefined;
let typingTimer: ReturnType<typeof setTimeout> | undefined;
const random = rng(0x7a71);

function startBusyChannel(): void {
  if (!busyChannelInterval || busyTimer != null) return;
  busyTimer = setInterval(() => {
    const s = mockState();
    appendMessage(s, nextBusyMessage(s.messages.get(G.lounge.ch.showcase)?.at(-1)));
  }, busyChannelInterval);
}

export function startSimulation(): void {
  startBusyChannel();
  if (typingTimer != null) return;
  const tick = () => {
    const channelId = /^\/channels\/[^/]+\/(\d+)/.exec(locationPath)?.[1];
    if (channelId != null) {
      const s = mockState();
      const guild = s.guildOf.get(channelId);
      const members = guild?.members.flatMap((m) => m.user_id != null && m.user_id !== ME.id && presenceOf(m.user_id).status !== "offline" ? [m.user_id] : []) ?? s.channels.get(channelId)?.recipient_ids ?? [];
      if (members.length > 0) {
        const userId = pick(random, members);
        dispatch("TYPING_START", { channel_id: channelId, guild_id: guild?.id, user_id: userId, timestamp: Math.floor(Date.now() / 1000), member: guild != null ? { ...messageMember(guild, userId), user: ALL_USERS.find((u) => u.id === userId) } : undefined });
      }
    }
    typingTimer = setTimeout(tick, 12_000 + Math.floor(random() * 8000));
  };
  typingTimer = setTimeout(tick, 12_000);
}

export function stopSimulation(): void {
  clearInterval(busyTimer);
  busyTimer = undefined;
  clearTimeout(typingTimer);
  typingTimer = undefined;
}
