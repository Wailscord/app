import { getChannel } from "@/stores/channel";
import { getVoiceState } from "@/stores/voiceState";

export function viewerSessions(channelId: string, ownerId: string, ids: string[]) {
  const channel = getChannel(channelId);
  if (!channel || !ids.length) return;
  const viewers = new Map<string, string>();
  for (const id of ids) {
    if (id === ownerId) continue;
    const voice = getVoiceState(channel.guild_id, id);
    if (voice?.channel_id === channelId && voice.session_id) viewers.set(id, voice.session_id);
  }
  return viewers.size ? viewers : undefined;
}
