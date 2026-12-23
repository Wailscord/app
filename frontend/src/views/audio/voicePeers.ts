import { ChannelType, type Channel } from "@/discord/types";
import { stageAgeRestricted } from "@/stores/actions/stage";
import { createMemo } from "@/stores/core";
import { can } from "@/stores/permission";
import { useRelationshipStore } from "@/stores/relationship";
import { needsVoiceWarning, restriction, type RestrictedPeers, type Restriction } from "@/stores/sharedSpaces";
import { stageSession } from "@/stores/stage";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { STAGE_MODERATOR } from "@/utils/permissions";

const memo = createMemo<RestrictedPeers>();

export function restrictedPeers(channelId: string): RestrictedPeers {
  return memo(channelId, [useVoiceStateStore.getState().v, useRelationshipStore.getState().v], () => {
    const peers = new Map<string, Restriction>();
    for (const { user_id } of getVoiceStatesForChannel(channelId)) {
      const kind = restriction(user_id);
      if (kind) peers.set(user_id, kind);
    }
    return peers;
  });
}

export function peersMatch(channelId: string, reviewed: RestrictedPeers) {
  const peers = restrictedPeers(channelId);
  if (peers === reviewed) return true;
  for (const [id, kind] of peers) if (reviewed.get(id) !== kind) return false;
  return true;
}

export interface StageReview {
  stageId: string;
  peers: RestrictedPeers;
}

export function needsPeerReview(channel: Channel, review?: StageReview) {
  const peers = restrictedPeers(channel.id);
  if (!peers.size) return false;
  if (channel.type !== ChannelType.GUILD_STAGE_VOICE) return needsVoiceWarning(peers.keys());
  if (can(STAGE_MODERATOR, channel) && !stageAgeRestricted()) return false;
  return !review || review.stageId !== stageSession(channel.id) || !peersMatch(channel.id, review.peers);
}
