import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getChannel, getChannelTree, isThread, isVoiceChannel } from "../channel";
import { batch } from "../core";
import { emit } from "../dispatcher";
import { getGuild, isUnavailable } from "../guild";
import { can } from "../permission";
import { isOptInEnabled, isPinned } from "../userGuildSettings";
import { MANAGE_CHANNEL } from "./channelSettings";
import { api } from "./messages";

export interface ChannelMove {
  id: string;
  parentId: string | null;
  anchor?: string;
  after?: boolean;
  first?: boolean;
}

export function canMoveChannel(channel: Channel): boolean {
  const guild = getGuild(channel.guild_id);
  if (!guild || isUnavailable(guild.id) || isThread(channel)) return false;
  const parent = getChannel(channel.parent_id);
  return can(Permissions.MANAGE_CHANNELS, parent?.type === ChannelType.GUILD_CATEGORY ? parent : guild);
}

interface Position {
  id: string;
  position: number;
  parent_id?: string | null;
  lock_permissions?: boolean;
}

function destination(guildId: string, channel: Channel, move: ChannelMove) {
  const groups = getChannelTree(guildId);
  if (channel.type === ChannelType.GUILD_CATEGORY) {
    if (move.parentId != null) throw new Error(t("QwTRlN"));
    return groups.flatMap(({ category }) => category ? [category] : []);
  }
  const group = groups.find(({ category }) => (category?.id ?? null) === move.parentId);
  if (!group) throw new Error(t("QwTRlN"));
  if (!can(MANAGE_CHANNEL, group.category ?? getGuild(guildId))) throw new Error(t("RW4lJz"));
  return group.channels.filter((c) => isVoiceChannel(c) === isVoiceChannel(channel));
}

function positions(guildId: string, channel: Channel, move: ChannelMove, sync: boolean): Position[] {
  const peers = destination(guildId, channel, move);
  const from = peers.findIndex((c) => c.id === channel.id);
  if (from >= 0) peers.splice(from, 1);
  let to = move.first ? 0 : peers.length;
  if (move.anchor != null) {
    to = peers.findIndex((c) => c.id === move.anchor);
    if (to < 0 || isPinned(peers[to]) || !can(Permissions.VIEW_CHANNEL, peers[to])) throw new Error(t("XpUuoU"));
    if (move.after) to++;
  }
  const reparent = (channel.parent_id ?? null) !== move.parentId;
  if (from === to && !reparent) return [];
  peers.splice(to, 0, channel);
  const changes: Position[] = [];
  for (const [position, peer] of peers.entries()) {
    const item: Position = { id: peer.id, position };
    if (peer === channel && reparent) {
      item.parent_id = move.parentId;
      if (sync) item.lock_permissions = true;
    } else if (peer.position === position) continue;
    changes.push(item);
  }
  return changes;
}

export async function moveChannel(move: ChannelMove, sync = false): Promise<void> {
  const channel = getChannel(move.id);
  const guild = getGuild(channel?.guild_id);
  if (!guild || !channel || !canMoveChannel(channel)) {
    throw new Error(t("RW4lJz"));
  }
  if (isPinned(channel)) throw new Error(t("K82phZ"));
  if (isOptInEnabled(guild.id)) throw new Error(t("0eydyj"));
  const parent = getChannel(move.parentId);
  if (sync && (!parent || !can(Permissions.MANAGE_ROLES, parent) || !can(Permissions.MANAGE_ROLES, channel))) {
    throw new Error(t("RW4lJz"));
  }
  const changes = positions(guild.id, channel, move, sync);
  if (!changes.length) return;
  const previous = changes.map((item) => getChannel(item.id));
  await api<void>("PATCH", `/guilds/${guild.id}/channels`, changes);
  batch(() => {
    for (const [i, { lock_permissions, ...patch }] of changes.entries()) {
      const current = getChannel(patch.id);
      if (!current || current !== previous[i]) continue;
      const overwrites = lock_permissions ? getChannel(patch.parent_id)?.permission_overwrites ?? [] : current.permission_overwrites;
      emit("CHANNEL_UPDATE", { ...patch, permission_overwrites: overwrites });
    }
  });
}
