import { definePersonalizedCache } from "./actions/consent";
import { api } from "./actions/messages";

interface Affinity { channel_id: string; score?: number }

const cache = definePersonalizedCache("wailscord-channel-affinities", 12 * 3_600_000, { channels: [] as string[] }, async () => {
  const body = await api<{ channel_affinities: Affinity[] }>("GET", "/users/@me/affinities/v2/channels");
  if (!Array.isArray(body?.channel_affinities)) return;
  return { channels: body.channel_affinities.toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0)).map((row) => row.channel_id) };
});

export const useChannelAffinities = cache.store;
export const loadChannelAffinities = cache.load;
