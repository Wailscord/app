import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { useKeybinds } from "@/keybinds";
import { getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel, getChannelTree, isVoiceChannel } from "@/stores/channel";
import { getGuild, getGuilds } from "@/stores/guild";
import { can } from "@/stores/permission";
import { stageSession } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { inVoice } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { canJoinCall, voiceEntryAllowed } from "./calls";
import { streamConnection, switchSource, useLiveVoice } from "./liveVoice";

export function voiceDestination(id?: string) {
  const channel = getChannel(id);
  return channel && isVoiceChannel(channel) && canJoinCall(channel) ? channel : undefined;
}

export function voiceCategory(channel: Channel) {
  const parent = getChannel(channel.parent_id);
  if (parent?.type === ChannelType.GUILD_CATEGORY && parent.guild_id === channel.guild_id && can(Permissions.VIEW_CHANNEL, parent)) return parent.name;
}

export function voiceDestinations(guildId: string | null, query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const guild = getGuild(guildId);
  const matches: Channel[] = [];
  const servers = terms.length ? getGuilds() : guild ? [guild] : [];
  for (const server of servers) {
    for (const group of getChannelTree(server.id)) {
      for (const channel of group.channels) {
        if (!isVoiceChannel(channel)) continue;
        if (terms.length) {
          const text = `${channel.name ?? ""} ${voiceCategory(channel) ?? ""} ${server.name}`.toLocaleLowerCase();
          if (!terms.every((term) => text.includes(term))) continue;
        }
        if (canJoinCall(channel)) matches.push(channel);
      }
    }
  }
  return matches;
}

export function voiceShortcut(shortcut: string) {
  const binding = useKeybinds.getState().find((b) => b.enabled && b.action === "switchVoice" && b.shortcut === shortcut);
  const channel = getChannel(binding?.channelId);
  if (!binding || !channel || !isVoiceChannel(channel)) return;
  const request = voiceJoinRequest(channel.id);
  if (request) return () => useKeybinds.getState().includes(binding) ? request() : undefined;
}

export interface VoiceJoinTarget {
  channel: Channel;
  stageId?: string;
  source?: VoiceState;
}

export function voiceJoinRequest(channelId: string) {
  const account = getCurrentUserId();
  const session = getVoiceSessionId();
  const auth = useUserStore.getState().authSession;
  const channel = getChannel(channelId);
  if (!channel || !account || !session || (!isVoiceChannel(channel) && channel.type !== ChannelType.PUBLIC_THREAD)) return;
  const stageId = channel.type === ChannelType.GUILD_STAGE_VOICE ? stageSession(channel.id) : undefined;
  const from = useLiveVoice.getState().call?.channelId;
  if (from === channel.id) return;
  const origin = from ? streamConnection(from)?.signal : undefined;

  const resolve = (): VoiceJoinTarget | undefined => {
    if (origin?.aborted || getCurrentUserId() !== account || getVoiceSessionId() !== session || useUserStore.getState().authSession !== auth) return;
    const latest = getChannel(channel.id);
    if (!latest?.guild_id || latest.guild_id !== channel.guild_id || latest.type !== channel.type || !voiceEntryAllowed(latest.guild_id) ||
        (channel.type === ChannelType.PUBLIC_THREAD && latest.parent_id !== channel.parent_id) ||
        (stageId && stageSession(latest.id) !== stageId) || !canJoinCall(latest)) return;
    const { call } = useLiveVoice.getState();
    if (call?.channelId !== from) return;
    if (!call) return inVoice() ? undefined : { channel: latest, stageId };
    if (!origin) return;
    const source = switchSource();
    if (source) return { channel: latest, source, stageId };
  };
  if (resolve()) return resolve;
}
