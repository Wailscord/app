import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { hasPermission, Permissions } from "@/utils/permissions";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { getChannel, getChannelTree, isVoiceChannel } from "../channel";
import { channelBarrier } from "../channelAccess";
import { getGuild } from "../guild";
import { getMember } from "../member";
import { computePermissions } from "../permission";
import { stageSession } from "../stage";
import { getCurrentUserId } from "../user";
import { getVoiceState, getVoiceStatesForChannel } from "../voiceState";
import { api } from "./messages";
import { getVoiceSessionId } from "./voiceStatus";

function voiceRoom(guildId: string, channel: Channel | undefined) {
  if (!channel || channel.guild_id !== guildId || !isVoiceChannel(channel) || channelBarrier(channel, guildId)) return;
  if (channel.type !== ChannelType.GUILD_STAGE_VOICE) return { channel };
  return { channel, stageId: stageSession(channel.id) };
}

export function getVoiceMember(guildId: string, userId: string) {
  const account = getCurrentUserId();
  const guild = getGuild(guildId);
  const state = getVoiceState(guildId, userId);
  const member = getMember(guildId, userId);
  if (!guild || !account || !getVoiceSessionId() || !state?.channel_id || !member?.joined_at || ((member.flags ?? 0) & (1 << 4)) !== 0) return;
  const source = voiceRoom(guildId, getChannel(state.channel_id));
  if (!source) return;
  const permissions = computePermissions(source.channel);
  const audience = source.stageId != null && state.suppress;
  const self = account === userId;
  return {
    account, guild, state, self, stageId: source.stageId,
    mute: !audience && hasPermission(permissions, Permissions.MUTE_MEMBERS),
    deaf: !audience && hasPermission(permissions, Permissions.DEAFEN_MEMBERS),
    move: !self && hasPermission(permissions, Permissions.MOVE_MEMBERS),
  };
}

type Participant = NonNullable<ReturnType<typeof getVoiceMember>>;
type Destination = NonNullable<ReturnType<typeof voiceRoom>>;

function destination(target: Participant, channel: Channel | undefined) {
  if (!channel || channel.id === target.state.channel_id || (!target.self && !target.move)) return;
  const room = voiceRoom(target.guild.id, channel);
  if (!room) return;
  const permissions = computePermissions(channel);
  if (!target.self && !hasPermission(permissions, Permissions.MOVE_MEMBERS)) return;
  if (!hasPermission(permissions, Permissions.CONNECT) &&
      (target.self || !hasPermission(computePermissions(channel, target.state.user_id), Permissions.CONNECT))) return;
  if (!voiceChannelFull(target.guild, channel, getVoiceStatesForChannel(channel.id), permissions)) return room;
}

export function voiceDestinations(target: Participant) {
  const rooms: Destination[] = [];
  if (!target.self && !target.move) return rooms;
  for (const group of getChannelTree(target.guild.id)) {
    for (const channel of group.channels) {
      const room = destination(target, channel);
      if (room) rooms.push(room);
    }
  }
  return rooms;
}

export async function changeMemberVoice(target: Participant, action: "mute" | "deaf" | "disconnect" | Destination) {
  const { guild, state } = target;
  const current = getVoiceMember(guild.id, state.user_id);
  if (!current || current.account !== target.account || current.state !== state || current.stageId !== target.stageId) {
    throw new Error(t("RW4lJz"));
  }
  const path = `/guilds/${guild.id}/members/${state.user_id}`;
  if (action === "mute" || action === "deaf") {
    if (!current[action]) throw new Error(t("RW4lJz"));
    return api<void>("PATCH", path, { [action]: !state[action] });
  }
  if (!current.move) throw new Error(t("RW4lJz"));
  if (action === "disconnect") return api<void>("PATCH", path, { channel_id: null });
  const room = destination(current, getChannel(action.channel.id));
  if (!room || room.stageId !== action.stageId) throw new Error(t("RW4lJz"));
  return api<void>("PATCH", path, { channel_id: room.channel.id });
}
