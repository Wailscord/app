import { useSyncExternalStore } from "react";
import { WHITEBOARD_APPLICATION_ID } from "@/discord/embeddedActivities";
import { ChannelType, type Channel, type User, type VoiceState } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { getLocalVoiceState } from "./actions/voiceStatus";
import { getChannel, isThread, isThreadParent, isVoiceChannel, useChannelStore } from "./channel";
import { createMemo } from "./core";
import { on } from "./dispatcher";
import { useEmbeddedActivitiesStore } from "./embeddedActivities";
import { Active, getGuildEvents, useEventStore } from "./events";
import { getFavorites, isFavorite } from "./favorites";
import { getGuild, useGuildStore } from "./guild";
import { useMemberStore } from "./member";
import { can } from "./permission";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { getStage, stageRole, useStageStore } from "./stage";
import { getUser, useUserStore } from "./user";
import { isChannelMuted, isMuted, useUserGuildSettingsStore } from "./userGuildSettings";
import { useUserSettingsStore } from "./userSettings";
import { getVoiceStatesForChannel, useVoiceStateStore } from "./voiceState";

export interface MediaState {
  audio: boolean;
  video: boolean;
  screenshare: boolean;
  liveStage: boolean;
  activeEvent: boolean;
  activity: boolean;
  connected: boolean;
}

export const noMedia: MediaState = { audio: false, video: false, screenshare: false, liveStage: false, activeEvent: false, activity: false, connected: false };
const memo = createMemo<MediaState>();
const previous = new Map<string, MediaState>();

on(["READY", "LOGOUT"], () => previous.clear());

const fields = ["audio", "video", "screenshare", "liveStage", "activeEvent", "activity", "connected"] as const;

function stable(id: string, next: MediaState): MediaState {
  const last = previous.get(id);
  if (last && fields.every((field) => last[field] === next[field])) return last;
  previous.set(id, next);
  return next;
}

export function guildActivities(guildId: string) {
  const rows = [];
  for (const row of useEmbeddedActivitiesStore.getState().instances.values()) {
    if (row.location.guild_id !== guildId || row.application_id === WHITEBOARD_APPLICATION_ID || !row.participants.length) continue;
    const channel = getChannel(row.location.channel_id);
    if (channel?.type === ChannelType.GUILD_SPACE || row.participants.some(({ user_id }) => isBlockedOrIgnored(user_id))) continue;
    rows.push({ row, channel });
  }
  return rows;
}

const activeEvent = (guildId: string) => getGuildEvents(guildId).find((event) => event.status === Active);

function counts(guildId: string, channel: Channel | undefined): channel is Channel {
  return channel != null && channel.type !== ChannelType.GUILD_STAGE_VOICE && channel.id !== getGuild(guildId)?.afk_channel_id &&
    can(Permissions.VIEW_CHANNEL, channel) && !isChannelMuted(guildId, channel.id);
}

function compute(guildId: string): MediaState {
  const own = getLocalVoiceState(guildId);
  const states = useVoiceStateStore.getState().states.get(guildId);
  const activities = guildActivities(guildId);
  const event = activeEvent(guildId);
  if (own?.channel_id) {
    const room = getChannel(own.channel_id);
    return {
      audio: true, video: getVoiceStatesForChannel(own.channel_id).some((state) => state.self_video), screenshare: own.self_stream === true,
      liveStage: room?.type === ChannelType.GUILD_STAGE_VOICE, activeEvent: event?.channel_id === own.channel_id,
      activity: activities.length > 0, connected: true,
    };
  }
  if (isMuted(guildId) || !states?.size && !activities.length && !event) return noMedia;
  let audio = false, video = false, screenshare = false, liveStage = false;
  for (const state of states?.values() ?? []) {
    if (isBlockedOrIgnored(state.user_id)) continue;
    const channel = getChannel(state.channel_id);
    if (!liveStage && channel?.type === ChannelType.GUILD_STAGE_VOICE && getStage(channel.id) && can(Permissions.VIEW_CHANNEL, channel)) liveStage = true;
    if (!counts(guildId, channel)) continue;
    audio = true;
    video ||= state.self_video === true;
    screenshare ||= state.self_stream === true;
    if (video && screenshare && liveStage) break;
  }
  return {
    audio, video, screenshare, liveStage, activeEvent: event != null, connected: false,
    activity: activities.some(({ channel }) => channel != null && (isVoiceChannel(channel) || isThreadParent(channel) || isThread(channel))),
  };
}

function versions() {
  return [useVoiceStateStore.getState().v, useEmbeddedActivitiesStore.getState().v, useEventStore.getState().v, useStageStore.getState().v,
    useUserGuildSettingsStore.getState().v, useRelationshipStore.getState().v, useGuildStore.getState().v, useMemberStore.getState().v];
}

export function getGuildMedia(guildId: string): MediaState {
  return memo(guildId, versions(), () => stable(guildId, compute(guildId)));
}

function subscribe(update: () => void) {
  const off = [useVoiceStateStore, useEmbeddedActivitiesStore, useEventStore, useStageStore, useUserGuildSettingsStore, useRelationshipStore,
    useGuildStore, useMemberStore].map((store) => store.subscribe(update));
  return () => { for (const stop of off) stop(); };
}

export function useGuildMedia(guildId: string | undefined): MediaState {
  const read = () => guildId ? getGuildMedia(guildId) : noMedia;
  return useSyncExternalStore(subscribe, read, read);
}

export function useFolderMedia(guildIds: readonly string[]): MediaState {
  const read = () => {
    for (const id of guildIds) {
      const media = getGuildMedia(id);
      if (media.connected) return media;
    }
    return noMedia;
  };
  return useSyncExternalStore(subscribe, read, read);
}

export function useCallMedia(channelId: string): MediaState {
  const read = () => memo(`call:${channelId}`, versions(), () => {
    const states = getVoiceStatesForChannel(channelId);
    if (!states.length) return noMedia;
    const video = states.some((state) => state.self_video);
    return stable(`call:${channelId}`, { ...noMedia, audio: !video, video, screenshare: states.some((state) => state.self_stream),
      connected: getLocalVoiceState(null)?.channel_id === channelId });
  });
  return useSyncExternalStore(subscribe, read, read);
}

export interface MediaUsers {
  voice: User[];
  speakers: User[];
  listeners: number;
  streams: User[];
  activities: User[];
}

const known = (ids: Iterable<string>) => [...new Set(ids)].flatMap((id) => isBlockedOrIgnored(id) ? [] : getUser(id) ?? []);

function mediaUsers(states: Iterable<VoiceState>, active: Iterable<string>, room: (state: VoiceState) => "voice" | "stage" | undefined): MediaUsers {
  const activities = known(active);
  const placed = new Set(activities.map(({ id }) => id));
  const voice: string[] = [], speakers: string[] = [], streams: string[] = [];
  let listeners = 0;
  for (const state of states) {
    const kind = room(state);
    if (kind === "stage") {
      if (stageRole(state) === "speaker") speakers.push(state.user_id);
      else listeners++;
    } else if (kind && !placed.has(state.user_id)) (state.self_stream ? streams : voice).push(state.user_id);
  }
  return { voice: known(voice), speakers: known(speakers), listeners, streams: known(streams), activities };
}

export function guildMediaUsers(guildId: string): MediaUsers {
  const afk = getGuild(guildId)?.afk_channel_id;
  return mediaUsers(useVoiceStateStore.getState().states.get(guildId)?.values() ?? [],
    guildActivities(guildId).flatMap(({ row }) => row.participants.map(({ user_id }) => user_id)), (state) => {
      const channel = getChannel(state.channel_id);
      if (!channel || channel.id === afk || !can(Permissions.VIEW_CHANNEL, channel)) return;
      if (channel.type === ChannelType.GUILD_STAGE_VOICE) return "stage";
      return isChannelMuted(guildId, channel.id) ? undefined : "voice";
    });
}

export function callMediaUsers(channelId: string): MediaUsers {
  const active = [];
  for (const row of useEmbeddedActivitiesStore.getState().instances.values()) {
    if (row.location.channel_id === channelId) active.push(...row.participants.map(({ user_id }) => user_id));
  }
  return mediaUsers(getVoiceStatesForChannel(channelId), active, () => "voice");
}

export function useMediaVersion() {
  useVoiceStateStore((s) => s.v);
  useChannelStore((s) => s.v);
  useUserStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  useUserGuildSettingsStore((s) => s.v);
  useEmbeddedActivitiesStore((s) => s.v);
}

const favoriteChannels = () => Object.values(getFavorites()).flatMap(({ id }) => getChannel(id) ?? []);

export function useFavoriteMedia(): MediaState {
  const read = () => memo("favorites", [...versions(), useUserSettingsStore.getState().v, useChannelStore.getState().v], () => {
    const media = { ...noMedia };
    for (const { id, guild_id } of favoriteChannels()) {
      const states = getVoiceStatesForChannel(id);
      const own = getLocalVoiceState(guild_id ?? null);
      if (own?.channel_id === id) {
        const video = states.some((state) => state.self_video);
        return stable("favorites", { ...noMedia, connected: true, audio: !video, video, screenshare: own.self_stream === true });
      }
      media.screenshare ||= states.some((state) => state.self_stream);
    }
    media.activity = Array.from(useEmbeddedActivitiesStore.getState().instances.values()).some(({ location, participants }) =>
      participants.length > 0 && location.channel_id != null && isFavorite(location.channel_id));
    return stable("favorites", media);
  });
  return useSyncExternalStore(subscribe, read, read);
}

export function favoriteMediaUsers(): MediaUsers {
  const channels = favoriteChannels();
  const active = [];
  for (const row of useEmbeddedActivitiesStore.getState().instances.values()) {
    if (row.location.channel_id != null && isFavorite(row.location.channel_id)) active.push(...row.participants.map(({ user_id }) => user_id));
  }
  return mediaUsers(channels.flatMap(({ id }) => getVoiceStatesForChannel(id)), active, ({ channel_id }) =>
    getChannel(channel_id)?.type === ChannelType.GUILD_STAGE_VOICE ? "stage" : "voice");
}
