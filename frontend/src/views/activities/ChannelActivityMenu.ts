import type { MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { isThread } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { noRooms, roomJoin, useChannelRooms } from "@/stores/channelRooms";
import { useGuildStore } from "@/stores/guild";
import { useMemberStore } from "@/stores/member";
import { useRelationshipStore } from "@/stores/relationship";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { useSelectedChannelId } from "@/stores/selected";
import { useApplicationTestMode } from "@/stores/testMode";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { canInviteToGame } from "./activityInvite";
import { roomInvitation } from "./ActivityRoomInvite";
import { usePartyMenuInvites } from "./inviteToGame";

function canPost(channel: Channel) {
  switch (channel.type) {
    case ChannelType.GROUP_DM:
      if (channel.managed) return false;
      break;
    case ChannelType.GUILD_TEXT: case ChannelType.GUILD_SPACE: case ChannelType.GUILD_ANNOUNCEMENT:
    case ChannelType.GUILD_VOICE: case ChannelType.GUILD_STAGE_VOICE:
      break;
    default: if (!isThread(channel)) return false;
  }
  const account = getCurrentUserId();
  return !!account && canInviteToGame(channel, account);
}

export function canShowRooms(channel: Channel) {
  if (channel.type === ChannelType.GUILD_VOICE) return !!channel.guild_id && !channelBarrier(channel, channel.guild_id);
  return (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_SPACE ||
    channel.type === ChannelType.GROUP_DM) && canPost(channel);
}

export function useChannelActivityMenu(channel: Channel | undefined): MenuEntry[][] {
  useSelectedChannelId();
  useUserStore(s => s.authSession);
  useUserStore(s => s.currentUserId && s.users.get(s.currentUserId));
  useRelationshipStore(s => channel?.type === ChannelType.GROUP_DM && s.v);
  const writable = useAccess(() => !!channel && canPost(channel));
  const invites = usePartyMenuInvites(channel && writable ? { channel, contextMenu: true } : undefined);
  const listing = useChannelRooms(writable || channel?.type === ChannelType.GUILD_VOICE ? channel : undefined);
  const rooms = (channel && listing.get(channel.id)) ?? noRooms;
  const live = rooms.length > 0;
  useMainActivityStore(s => live && s);
  useMemberStore(s => live && s.v);
  useGuildStore(s => live && s.v);
  useRolePreviewStore(s => live && s.v);
  useApplicationTestMode(s => live && s.v);
  useVoiceStateStore(s => live && channel?.type === ChannelType.GUILD_VOICE && s.v);
  const hidden = useStreamerMode(hidePersonalInformation);
  const join: MenuEntry[] = [];
  if (channel) for (const room of rooms) {
    const review = roomJoin(channel, room, canShowRooms);
    if (!review) continue;
    const { app, instance } = room;
    const { self, joined, joining } = review;
    join.push({ type: "item", id: `embedded-activity-join-${app.id}`, subtext: app.name, disabled: self || joining,
      label: t(joined ? "DPfdsq" : self ? "0OiwfH" : joining ? "bf6Ci7" : "4i2vj+"), action: review.join });
    if (!hidden) {
      const invitation = roomInvitation(channel, instance);
      if (invitation) invites.unshift(invitation);
    }
  }
  return [invites, join];
}
