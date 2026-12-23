import { useRef, useSyncExternalStore } from "react";
import { shallow } from "zustand/shallow";
import { ChannelType, type Channel } from "@/discord/types";
import { storeAccess } from "@/stores";
import { canViewEvent } from "@/stores/actions/events";
import { getSoundboardAccess } from "@/stores/actions/guildSoundboard";
import { getVisibleStage } from "@/stores/actions/stage";
import { unreadChannelIds } from "@/stores/actions/channels";
import { getChannel, getPrivateChannels, isPrivateChannel, useChannelStore } from "@/stores/channel";
import { canDownloadMedia, canReadHistory, canViewGuildContent, channelBarrier, useAgreements } from "@/stores/channelAccess";
import { getGuildEvent, useEventStore } from "@/stores/events";
import { getEmojis, getGuild, getRole, getSortedRoles, getStickers, useGuildStore } from "@/stores/guild";
import { useLibraryStore } from "@/stores/library";
import { getMember, useMemberStore } from "@/stores/member";
import { useMessageStore } from "@/stores/message";
import { can } from "@/stores/permission";
import { restrictedRequest } from "@/stores/requests";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { getMentionCount, hasUnread, useReadStateStore } from "@/stores/readState";
import { useSelectedChannelStore, useSelectedGuildStore } from "@/stores/selected";
import { useSoundboardStore } from "@/stores/soundboard";
import { useStageStore } from "@/stores/stage";
import { getRelationship, useRelationshipStore } from "@/stores/relationship";
import { getTypingUsers, useTypingStore } from "@/stores/typing";
import { getCurrentUser, getUser, useUserStore } from "@/stores/user";
import { isGuildOrCategoryOrChannelMuted, useUserGuildSettingsStore } from "@/stores/userGuildSettings";
import { getDiscoverableVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { displayAvatarURL } from "@/utils/cdn";
import { useUserSettingsStore } from "@/stores/userSettings";
import { displayName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import type { DiscordData } from "./api";
import * as lookup from "./lookup";

function canView(channel: Channel): boolean {
  if (channel.type !== ChannelType.GUILD_CATEGORY) return !channelBarrier(channel, isPrivateChannel(channel) ? null : channel.guild_id ?? null);
  return channel.guild_id != null && canViewGuildContent(channel.guild_id) && can(Permissions.VIEW_CHANNEL, channel);
}

export const discordData: DiscordData = {
  ...storeAccess,
  ...lookup,
  getLogin: () => useUserStore.getState().authSession ?? undefined,
  getRole,
  getRoles: getSortedRoles,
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
  getDisplayName: (userId, guildId) => displayName(getUser(userId), guildId ? getMember(guildId, userId) : undefined, getRelationship(userId)),
  getAvatarUrl: (userId, guildId) => displayAvatarURL(getUser(userId) ?? { id: userId, avatar: null }, guildId ? getMember(guildId, userId) : undefined, guildId ?? undefined),
  getVoiceState: getDiscoverableVoiceState,
  getTypingUsers,
  isMuted: (id) => isGuildOrCategoryOrChannelMuted(getChannel(id)?.guild_id, id),
  getUnreadChannels: (guildId) => guildId ? unreadChannelIds(guildId) : getPrivateChannels().flatMap(({ id }) => hasUnread(id) || getMentionCount(id) > 0 ? [id] : []),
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
  useSelectedGuildStore, useSelectedChannelStore, useEventStore, useStageStore, useSoundboardStore, useLibraryStore, useVoiceStateStore, useRelationshipStore, useUserSettingsStore, useTypingStore, useReadStateStore, useUserGuildSettingsStore];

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
