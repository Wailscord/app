import type { Message } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { isHistoryMessage } from "@/views/chat/constants";
import { messageRestriction } from "@/views/chat/restrictions";
import { getChannel, isThread, useChannelStore } from "./channel";
import { canReadHistory, canViewGuildContent, restrictedSpace, subscribeAgreements, useAccess } from "./channelAccess";
import { getGuildExperimentBucket, getUserExperimentBucket, useExperimentStore } from "./experiments";
import { getGuild, isJoinedGuild, useGuildStore } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import { useRelationshipStore } from "./relationship";
import { currentUserInRestrictedHours, useRestrictedHours } from "./restrictedHours";
import { getRolePreview, useRolePreviewStore } from "./rolePreview";
import { getCurrentUser, useUserStore } from "./user";

export interface SmartScope { guildId: string; channelIds: readonly string[] }
export interface SmartQuery extends SmartScope { text: string; key: string }

const utility = murmurhash3("2026-03-conversation-highlighting-utility");
const nlpUser = murmurhash3("2026-09-mobile-nlp-search-user-flag");
const nlpGuild = murmurhash3("2026-09-mobile-nlp-search-guild-experiment");

export function smartChannel(guildId: string, id: string) {
  const channel = getChannel(id);
  if (!channel || channel.guild_id !== guildId || restrictedSpace(channel) || !canReadHistory(channel)) return false;
  const source = isThread(channel) ? getChannel(channel.parent_id) : channel;
  return !!source && !((source.flags ?? 0) & (1 << 11));
}

export function canSmartSearch({ guildId, channelIds }: SmartScope): boolean {
  if (!snowflake(guildId) || guildId === "373" || !isJoinedGuild(guildId) || !canViewGuildContent(guildId) || getRolePreview(guildId)) return false;
  const guild = getGuild(guildId);
  if (!guild?.features?.includes("DISCOVERABLE")) return false;
  const highlights = guild.features.includes("CONVERSATIONS_EXTRACTION_PROCESSING") && getUserExperimentBucket(utility) === 2;
  if (!highlights && (getUserExperimentBucket(nlpUser) !== 1 || getGuildExperimentBucket(guildId, nlpGuild) !== 1)) return false;
  const user = getCurrentUser(), member = getMember(guildId, user?.id);
  if (!user || !member || member.pending || !useUserStore.getState().authSession || !useLurkingStore.getState().connected ||
    useRestrictedHours.getState().active || user.restricted_schedule && currentUserInRestrictedHours()) return false;
  return channelIds.every((id) => snowflake(id) && smartChannel(guildId, id));
}

export function canCite(scope: SmartScope, message: Message): boolean {
  return (message.guild_id == null || message.guild_id === scope.guildId) && isHistoryMessage(message) && !messageRestriction(message) &&
    (!scope.channelIds.length || scope.channelIds.includes(message.channel_id)) && smartChannel(scope.guildId, message.channel_id);
}

export function useSmartAccess(scope: SmartScope | undefined, currentChannelId: string) {
  const select = () => !!scope && canSmartSearch(scope) && smartChannel(scope.guildId, currentChannelId);
  useExperimentStore(select);
  useRestrictedHours(select);
  useLurkingStore(select);
  return useAccess(select);
}

export function watchSmartAccess(recheck: (reset: boolean) => void) {
  const check = () => recheck(false);
  for (const store of [useChannelStore, useGuildStore, useMemberStore, useRolePreviewStore, useRestrictedHours, useExperimentStore, useRelationshipStore]) {
    store.subscribe(check);
  }
  subscribeAgreements(check);
  useUserStore.subscribe((s, prev) => recheck(s.authSession !== prev.authSession || s.currentUserId !== prev.currentUserId ||
    s.authenticatorRevision !== prev.authenticatorRevision));
  useLurkingStore.subscribe((s, prev) => recheck(s.generation !== prev.generation || s.sessionId !== prev.sessionId));
}
