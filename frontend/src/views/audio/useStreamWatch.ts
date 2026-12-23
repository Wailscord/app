import type { VoiceState } from "@/discord/types";
import { watchAfterVoiceJoin } from "@/markdown/voiceInvite";
import { channelPath, getRoute, navigate } from "@/router";
import { getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { getCurrentUserId } from "@/stores/user";
import { liveInviteStream, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { joinVoiceShortcut } from "./GuildVoiceJoin";
import { voiceJoinRequest } from "./voiceTargets";
import { useWatchLabels } from "./watchLabels";
import { useWatching, watchStream } from "./watchStream";

interface Options {
  target: VoiceInviteTarget;
  stream: VoiceState;
  connected: boolean;
  watching: boolean;
  current(): boolean;
  close?(): void;
}

export function useStreamWatch({ target, stream, connected, watching, current, close }: Options) {
  const session = getVoiceSessionId();
  const self = stream.user_id === getCurrentUserId();
  const request = !connected && !self ? voiceJoinRequest(target.channelId) : undefined;
  const { label, description, blocked } = useWatchLabels({
    channel: getChannel(target.channelId), own: self, watching, connected, canJoin: !!request?.()?.channel,
  });
  const available = !!session && !self && !blocked && typeof VideoDecoder !== "undefined";
  const another = useWatching(s => s.streams.some(w => w.channelId === target.channelId && w.ownerId !== stream.user_id));
  function watch(add: boolean) {
    const valid = () => current() && session === getVoiceSessionId() && liveInviteStream(target)?.session_id === stream.session_id;
    if (!available || !session || !valid() || document.hidden || request && !request()) return;
    close?.();
    navigate(channelPath(target.guildId, target.channelId));
    const route = getRoute();
    const here = () => getRoute() === route && valid();
    if (connected) {
      if (!watching && here()) watchStream(target.channelId, stream, add);
    } else if (request) {
      void watchAfterVoiceJoin(target, stream, session, here, new AbortController().signal,
        check => joinVoiceShortcut(() => check() ? request() : undefined));
    }
  }
  return { label, description, available, another, watch };
}
