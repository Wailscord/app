import { useLayoutEffect, useMemo, useReducer } from "react";
import { ChannelType, RelationshipType, type Channel, type User, type VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { S, t } from "@/i18n";
import { channelPath, getRoute, navigate } from "@/router";
import { openPrivateChannel } from "@/stores/actions/misc";
import { getChannel, getDMChannelId, isListedConversation, isVoiceChannel, useChannelStore } from "@/stores/channel";
import { channelBarrier, subscribeAgreements } from "@/stores/channelAccess";
import { friendInviteDM } from "@/stores/friendInvites";
import { useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useMemberStore } from "@/stores/member";
import { currentGameRequest, getRelationship, isBlockedOrIgnored, useRelationshipStore, type GameRequest, type StoredRelationship } from "@/stores/relationship";
import { getRolePreview, useRolePreviewStore } from "@/stores/rolePreview";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { displayName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { useFriendRows } from "../useFriendRows";
import type { SidebarFriend } from "./sidebarModel";

export interface SidebarRequest {
  key: string;
  user: User;
  name: string;
  target: StoredRelationship | GameRequest;
  applicationId?: string | null;
}

export interface SidebarOwner {
  account: string;
  generation: number;
  hideNames: boolean;
  hideInvites: boolean;
  current(): boolean;
  name(user: User, rel?: StoredRelationship): string;
  safe(text: string): string;
}

export function useSidebarOwner(): SidebarOwner | undefined {
  const account = useUserStore(s => s.currentUserId);
  const auth = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  const connected = useLurkingStore(s => s.connected);
  const hideNames = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  return useMemo(() => {
    if (!account || !connected) return;
    function current() {
      const gateway = useLurkingStore.getState();
      const privacy = useStreamerMode.getState();
      return gateway.connected && generation === gateway.generation && account === getCurrentUserId() &&
        auth === useUserStore.getState().authSession && hideNames === hidePersonalInformation(privacy) && hideInvites === hideInstantInvites(privacy);
    }
    function safe(text: string) { return hideInvites ? redactInvites(text) : text; }
    function name(user: User, rel?: StoredRelationship) { return hideNames ? t(S.UNKNOWN_USER) : safe(displayName(user, null, rel)); }
    return { account, generation, current, name, safe, hideNames, hideInvites };
  }, [account, auth, generation, connected, hideNames, hideInvites]);
}

function eligible(id: string, relationship?: StoredRelationship) {
  return snowflake(id) && id !== getCurrentUserId() && !isBlockedOrIgnored(id) && !relationship?.user_ignored && !relationship?.is_spam_request;
}

export function sameFriend(owner: SidebarOwner, row: SidebarFriend) {
  const id = row.user.id;
  return owner.current() && getRelationship(id) === row.relationship && row.relationship.type === RelationshipType.FRIEND &&
    eligible(id, row.relationship) && (getUser(id) ?? row.relationship.user) === row.user;
}

export function sameRequest(owner: SidebarOwner, row: SidebarRequest) {
  const { target, user } = row;
  const relationship = getRelationship(user.id);
  if (!owner.current() || !eligible(user.id, relationship) || (getUser(user.id) ?? relationship?.user) !== user) return false;
  return "application_id" in target ? currentGameRequest(target) : target === relationship;
}

function visibleRoom(channel: Channel, voice: VoiceState) {
  if ((channel.guild_id ?? null) !== (voice.guild_id ?? null) || !snowflake(channel.id)) return false;
  if (channel.guild_id) return (isVoiceChannel(channel) || channel.type === ChannelType.PUBLIC_THREAD) &&
    !getRolePreview(channel.guild_id) && !channelBarrier(channel, channel.guild_id);
  return isListedConversation(channel) && dmRecipientIds(channel).has(voice.user_id) &&
    (channel.type !== ChannelType.DM || friendInviteDM(voice.user_id, channel.id) === channel.id);
}

export function sameRoom(owner: SidebarOwner, row: SidebarFriend) {
  if (!row.voice || !sameFriend(owner, row)) return false;
  const { channel, state } = row.voice;
  return getChannel(channel.id) === channel && getVoiceState(channel.guild_id, row.user.id) === state && visibleRoom(channel, state);
}

export function canMessage(row: SidebarFriend) {
  const { id, bot, system } = row.user;
  return !bot && !system && (getDMChannelId(id) == null || friendInviteDM(id) != null);
}

export async function messageFriend(owner: SidebarOwner, row: SidebarFriend) {
  if (!sameFriend(owner, row) || !canMessage(row)) return;
  const route = getRoute();
  const id = row.user.id;
  try {
    const channelId = await openPrivateChannel(id, false, "Friends");
    if (getRoute() === route && sameFriend(owner, row) && friendInviteDM(id, channelId) === channelId) navigate(channelPath(null, channelId));
  } catch (error) {
    if (sameFriend(owner, row) && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("R0RpRX"), { kind: "error" });
  }
}

function useFriendVoice() {
  const voice = useVoiceStateStore(s => s.v);
  const channels = useChannelStore(s => s.v);
  const guilds = useGuildStore(s => s.v);
  const members = useMemberStore(s => s.v);
  const preview = useRolePreviewStore(s => s.v);
  const relationships = useRelationshipStore(s => s.v);
  const [agreements, changed] = useReducer((value: number) => value + 1, 0);
  useLayoutEffect(() => subscribeAgreements(changed), []);
  return useMemo(() => {
    const rooms = new Map<string, NonNullable<SidebarFriend["voice"]>>();
    for (const scope of useVoiceStateStore.getState().states.values()) {
      for (const [id, state] of scope) {
        if (rooms.has(id) || getRelationship(id)?.type !== RelationshipType.FRIEND) continue;
        const channel = getChannel(state.channel_id);
        if (channel && visibleRoom(channel, state)) rooms.set(id, { channel, state });
      }
    }
    return rooms;
  }, [voice, channels, guilds, members, preview, relationships, agreements]);
}

export function useSidebarData(owner: SidebarOwner) {
  const { rows } = useFriendRows();
  const rooms = useFriendVoice();
  const games = useRelationshipStore(s => s.gameRequests);
  const revision = useRelationshipStore(s => s.v);
  return useMemo(() => {
    const friends: SidebarFriend[] = [], incoming: SidebarRequest[] = [], outgoing: SidebarRequest[] = [];
    function pending(key: string, user: User, target: SidebarRequest["target"], relationship?: StoredRelationship) {
      const applicationId = "application_id" in target ? target.application_id : target.origin_application_id;
      const list = target.type === RelationshipType.INCOMING_REQUEST ? incoming : outgoing;
      list.push({ key, user, target, applicationId, name: owner.name(user, relationship) });
    }
    for (const row of rows) {
      const { user, relationship: rel, status, activities } = row;
      if (user.id !== rel.id || !eligible(user.id, rel)) continue;
      if (rel.type === RelationshipType.FRIEND) {
        const game = activities.find(a => a.type === 0 || a.type === 5);
        const listening = activities.find(a => a.type === 2);
        friends.push({ ...row, name: owner.name(user, rel), game, listening, voice: rooms.get(user.id),
          offline: status !== "online" && status !== "idle" && status !== "dnd" });
      } else if (rel.type === RelationshipType.INCOMING_REQUEST || rel.type === RelationshipType.OUTGOING_REQUEST) {
        pending(user.id, user, rel, rel);
      }
    }
    for (const [key, request] of games) {
      const user = getUser(request.id), rel = getRelationship(request.id);
      if (user && eligible(user.id, rel) && snowflake(request.application_id)) pending(key, user, request, rel);
    }
    const newest = (a: SidebarRequest, b: SidebarRequest) => (b.target.since ?? "").localeCompare(a.target.since ?? "");
    return { friends, incoming: incoming.sort(newest), outgoing: outgoing.sort(newest) };
  }, [owner, rows, rooms, games, revision]);
}
