import { useRef, useSyncExternalStore } from "react";
import { shallow } from "zustand/shallow";
import { ChannelType, type Channel } from "@/discord/types";
import { storeAccess } from "@/stores";
import { canViewEvent } from "@/stores/actions/events";
import { getSoundboardAccess } from "@/stores/actions/guildSoundboard";
import { getVisibleStage } from "@/stores/actions/stage";
import { getChannel, isPrivateChannel, useChannelStore } from "@/stores/channel";
import { canDownloadMedia, canReadHistory, canViewGuildContent, channelBarrier, useAgreements } from "@/stores/channelAccess";
import { getGuildEvent, useEventStore } from "@/stores/events";
import { getEmojis, getGuild, getRole, getStickers, useGuildStore } from "@/stores/guild";
import { useLibraryStore } from "@/stores/library";
import { useMemberStore } from "@/stores/member";
import { useMessageStore } from "@/stores/message";
import { can } from "@/stores/permission";
import { restrictedRequest } from "@/stores/requests";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { useSelectedChannelStore, useSelectedGuildStore } from "@/stores/selected";
import { useSoundboardStore } from "@/stores/soundboard";
import { useStageStore } from "@/stores/stage";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import type { DiscordData } from "./api";

function canView(channel: Channel): boolean {
  if (channel.type !== ChannelType.GUILD_CATEGORY) return !channelBarrier(channel, isPrivateChannel(channel) ? null : channel.guild_id ?? null);
  return channel.guild_id != null && canViewGuildContent(channel.guild_id) && can(Permissions.VIEW_CHANNEL, channel);
}

export const discordData: DiscordData = {
  ...storeAccess,
  getLogin: () => useUserStore.getState().authSession ?? undefined,
  getRole,
  getEmojis,
  getStickers,
  getSound: (guildId, soundId) => {
    const sound = useSoundboardStore.getState().sounds.get(guildId)?.find((item) => item.sound_id === soundId);
    return sound && getSoundboardAccess(guildId)?.accountId === getCurrentUser()?.id ? sound : undefined;
  },
  getStage: (channelId, stageId) => getVisibleStage(channelId, stageId, getCurrentUser()?.id),
  getEvent: (guildId, eventId) => {
    const event = getGuildEvent(guildId, eventId);
    return event && canViewEvent(event) ? event : undefined;
  },
  hasPermission: (permission, id) => can(permission, getChannel(id) ?? getGuild(id)),
  canViewGuild: canViewGuildContent,
  canViewChannel: (id) => {
    const channel = getChannel(id);
    return channel != null && canView(channel);
  },
  canReadHistory: (id) => {
    const channel = getChannel(id);
    return channel != null && canReadHistory(channel) && !restrictedRequest(channel);
  },
  canDownload: canDownloadMedia,
};

const sources: { subscribe(changed: () => void): () => void }[] = [useUserStore, useGuildStore, useChannelStore, useMemberStore, useMessageStore, useAgreements, useRolePreviewStore,
  useSelectedGuildStore, useSelectedChannelStore, useEventStore, useStageStore, useSoundboardStore, useLibraryStore];

function subscribe(changed: () => void) {
  const stops = sources.map((store) => store.subscribe(changed));
  return () => { for (const stop of stops) stop(); };
}

export function useData<T>(select: (data: DiscordData) => T): T {
  const last = useRef<{ value: T }>(undefined);
  return useSyncExternalStore(subscribe, () => {
    const value = select(discordData);
    if (!last.current || !shallow(last.current.value, value)) last.current = { value };
    return last.current.value;
  });
}
