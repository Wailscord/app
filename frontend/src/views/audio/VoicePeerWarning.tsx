import { useEffect } from "react";
import { ChannelType, type Channel } from "@/discord/types";
import { useChannel, useVoiceStateStore } from "@/stores";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import { useEventVersion } from "@/stores/events";
import { useRelationshipStore } from "@/stores/relationship";
import { acknowledgeVoicePeers, type RestrictedPeers } from "@/stores/sharedSpaces";
import { useStageStore } from "@/stores/stage";
import { SharedSpaceWarning } from "@/views/chat/SharedSpaceWarning";
import { openModal } from "@/views/menus/shared";
import { StageJoinWarning } from "@/views/stage/StageWarning";
import { leaveVoice, useLiveVoice } from "./liveVoice";
import { needsPeerReview, peersMatch, restrictedPeers, type StageReview } from "./voicePeers";

function JoinWarning({ peers, current, confirm, close }: {
  peers: RestrictedPeers; current(): Channel | undefined; confirm(): void; close(): void;
}) {
  useVoiceSessionId();
  useEventVersion();
  useLiveVoice(current);
  useStageStore(current);
  useVoiceStateStore(current);
  useRelationshipStore(current);
  const channel = useAccess(current);
  useEffect(() => { if (!channel) close(); }, [channel, close]);
  if (channel?.type === ChannelType.GUILD_STAGE_VOICE) return <StageJoinWarning channel={channel} peers={peers} confirm={confirm} close={close} />;
  return channel && <SharedSpaceWarning channel={channel} peers={peers} mode="join" stay={confirm} leave={close} />;
}

export function reviewVoicePeers<T extends { channel: Channel; stageId?: string }>(
  request: () => T | undefined, proceed: (current: () => T | undefined, stageReview?: StageReview) => void,
) {
  const target = request();
  if (!target) return;
  const { channel, stageId } = target;
  const id = channel.id;
  const reviewed = restrictedPeers(id);
  function current() {
    const target = request();
    if (target && target.channel.id === id && peersMatch(id, reviewed)) return target;
  }
  if (!needsPeerReview(channel)) return proceed(current);
  const valid = () => {
    const latest = current()?.channel;
    if (latest && restrictedPeers(latest.id).size === reviewed.size) return latest;
  };
  openModal((close) => <JoinWarning peers={reviewed} current={valid} close={close} confirm={() => {
    close();
    if (!valid()) return;
    if (stageId) return proceed(current, { stageId, peers: reviewed });
    acknowledgeVoicePeers(reviewed.keys());
    proceed(current);
  }} />);
}

export function VoicePeerNotice({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId);
  const notice = useLiveVoice((s) => s.peerWarning);
  if (!notice || !channel) return null;
  function decide(stay: boolean) {
    if (!notice || useLiveVoice.getState().peerWarning !== notice) return;
    if (!stay) return leaveVoice();
    acknowledgeVoicePeers(notice.keys());
    useLiveVoice.setState({ peerWarning: undefined });
  }
  return <SharedSpaceWarning channel={channel} peers={notice} mode="joined" stay={() => decide(true)} leave={() => decide(false)} />;
}
