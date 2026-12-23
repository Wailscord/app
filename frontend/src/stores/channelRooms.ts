import { useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { isSelfActivity, WHITEBOARD_APPLICATION_ID, type EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import type { ApplicationRecord } from "@/discord/games";
import { mainActivitySupported } from "@/discord/mainActivity";
import { ChannelType, type Channel } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { launchChannelPlay, useMainActivityStore } from "./actions/mainActivity";
import { getPublicActivity, loadApplication, useApplications } from "./applications";
import { getChannel, isModeratorReportChannel } from "./channel";
import { isChannelListed, useAccess } from "./channelAccess";
import { menuActivityInstance, previewChannel, sameMenuChannel, visibleInstance } from "./channelActivity";
import { getOrCreate } from "./core";
import { useEmbeddedActivitiesStore } from "./embeddedActivities";
import { useExperimentStore } from "./experiments";
import { isJoinedGuild } from "./guild";
import { canViewGuildSpace } from "./guildSpaceAccess";
import { useLurkingStore } from "./lurking";
import { useReadStateStore } from "./readState";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { getSelectedChannelId, useSelectedChannelId } from "./selected";
import { getCurrentUser, getUser, useUserStore } from "./user";
import { useUserGuildSettingsStore } from "./userGuildSettings";

export interface ChannelRoom {
  app: ApplicationRecord;
  instance: EmbeddedActivityInstance;
}

export const noRooms: readonly ChannelRoom[] = [];
const noInstances: readonly EmbeddedActivityInstance[] = [];
const noChannels: ReadonlyMap<string, readonly ChannelRoom[]> = new Map();

function scopedInstances(scope: Channel | string) {
  const byApp = new Map<string, EmbeddedActivityInstance | null>();
  for (const row of useEmbeddedActivitiesStore.getState().instances.values()) {
    const { channel_id, guild_id, kind } = row.location;
    if (!channel_id || row.application_id === WHITEBOARD_APPLICATION_ID || !snowflake(row.application_id) ||
      kind !== "gc" && kind !== "pc" || (typeof scope === "string" ? guild_id !== scope : channel_id !== scope.id)) continue;
    const key = `${channel_id}:${row.application_id}`;
    byApp.set(key, byApp.has(key) ? null : row);
  }
  const result: EmbeddedActivityInstance[] = [];
  for (const row of byApp.values()) if (row) result.push(row);
  return result;
}

function roomAccess(channel: Channel) {
  if (!sameMenuChannel(previewChannel(channel.id), channel)) return false;
  if (channel.type === ChannelType.GROUP_DM) return !channel.managed;
  return !!channel.guild_id && isJoinedGuild(channel.guild_id) && !isModeratorReportChannel(channel) &&
    (channel.type !== ChannelType.GUILD_SPACE || canViewGuildSpace(channel.guild_id));
}

export function roomLeader(instance: EmbeddedActivityInstance) {
  const id = instance.participants[0]?.user_id;
  return id && !isBlockedOrIgnored(id) ? getUser(id) : undefined;
}

function available(row: EmbeddedActivityInstance) {
  return !isBlockedOrIgnored(row.application_id) && row.participants.some(p => !isBlockedOrIgnored(p.user_id));
}

export function useChannelRooms(scope: Channel | string | undefined): ReadonlyMap<string, readonly ChannelRoom[]> {
  const revision = useEmbeddedActivitiesStore(s => scope && s.v);
  const raw = useMemo(() => scope ? scopedInstances(scope) : noInstances, [scope, revision]);
  const live = raw.length > 0;
  useLurkingStore(s => live && s.sessionId);
  useExperimentStore(s => live && s.v);
  const relationships = useRelationshipStore(s => live && s.v);
  const sidebar = typeof scope === "string";
  useUserGuildSettingsStore(s => live && sidebar && s.v);
  useReadStateStore(s => live && sidebar && s.v);
  const selected = useSelectedChannelId();
  const select = useShallow(() => !live ? noInstances : raw.filter(row => {
    const channel = getChannel(row.location.channel_id);
    if (!channel || !visibleInstance(channel, row) || !available(row) || !roomAccess(channel)) return false;
    if (!sidebar) return !!scope && sameMenuChannel(channel, scope);
    return channel.type === ChannelType.GUILD_SPACE || isChannelListed(channel, selected);
  }));
  const rows = useAccess(() => select(undefined));
  const age = useUserStore(() => live && getCurrentUser()?.nsfw_allowed);
  const records = useApplications(s => rows.length > 0 && s.revision);
  useEffect(() => {
    for (const row of rows) {
      if (!getPublicActivity(row.application_id)) void loadApplication(row.application_id, true).catch(() => undefined);
    }
  }, [rows]);
  return useMemo(() => {
    if (!rows.length) return noChannels;
    const rooms = new Map<string, ChannelRoom[]>();
    for (const instance of rows) {
      const id = instance.location.channel_id;
      const app = getPublicActivity(instance.application_id);
      if (id && app && mainActivitySupported(app, age) && (!app.bot || !isBlockedOrIgnored(app.bot.id))) {
        getOrCreate(rooms, id, () => []).push({ app, instance });
      }
    }
    return rooms;
  }, [rows, age, records, relationships]);
}

export function roomJoin(channel: Channel, { app, instance }: ChannelRoom, canUse?: (channel: Channel) => boolean) {
  if (!menuActivityInstance(app, channel, instance)) return;
  const { accountId, sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  const { authSession } = useUserStore.getState();
  const selected = getSelectedChannelId();
  const { launch, ready } = useMainActivityStore.getState();
  const joining = !ready && launch?.applicationId === app.id && launch.destination?.channelId === channel.id &&
    launch.destination.instanceId === instance.composite_instance_id;
  const joined = isSelfActivity(instance, accountId, sessionId);
  const self = instance.participants.some(p => p.user_id === accountId);
  function join() {
    const state = useEmbeddedActivitiesStore.getState(), destination = getChannel(channel.id);
    if (self || joining || !authSession || authSession !== useUserStore.getState().authSession || state.epoch !== epoch ||
      state.accountId !== accountId || state.sessionId !== sessionId || selected !== getSelectedChannelId() ||
      useMainActivityStore.getState().launch !== launch || getPublicActivity(app.id) !== app ||
      !sameMenuChannel(destination, channel) || !roomAccess(destination) || canUse && !canUse(destination) ||
      app.bot && isBlockedOrIgnored(app.bot.id)) return;
    const current = menuActivityInstance(app, destination, instance);
    if (!current || !available(current) || current.participants.some(p => p.user_id === accountId)) return;
    if (!canUse && roomLeader(current)?.id !== instance.participants[0]?.user_id) return;
    launchChannelPlay(app, { channelId: channel.id, guildId: channel.guild_id, instanceId: instance.composite_instance_id });
  }
  return { joined, self, joining, join };
}
