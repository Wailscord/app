import { channelPath, getRoute, navigate, onRouteChange } from "@/router";
import { getChannel, useChannelStore } from "@/stores/channel";
import { afterBatch } from "@/stores/core";
import { friendInviteDM } from "@/stores/friendInvites";
import { useLurkingStore } from "@/stores/lurking";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

type Source = { subscribe(listener: () => void): () => void };

export function waitForDestination(ready: () => boolean, signal: AbortSignal, ...sources: Source[]) {
  return new Promise<void>((resolve) => {
    function check() { if (ready()) finish(); }
    const changed = () => afterBatch(check);
    const subscriptions = [useChannelStore, useLurkingStore, useUserStore, ...sources].map((s) => s.subscribe(changed));
    subscriptions.push(onRouteChange(finish));
    const timer = setTimeout(finish, 10_000);
    signal.addEventListener("abort", finish, { once: true });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      for (const unsubscribe of subscriptions) unsubscribe();
      resolve();
    }
  });
}

export async function openAcceptedFriendDM(id: string, channelId: string, account: string, signal: AbortSignal) {
  const origin = getRoute();
  const { authSession } = useUserStore.getState();
  const { generation, sessionId } = useLurkingStore.getState();
  function current() {
    const gateway = useLurkingStore.getState();
    return !signal.aborted && getRoute() === origin && account === getCurrentUserId() && authSession &&
      authSession === useUserStore.getState().authSession && generation === gateway.generation && sessionId &&
      sessionId === gateway.sessionId && !isBlockedOrIgnored(id) && !hidePersonalInformation(useStreamerMode.getState());
  }
  const ready = () => !current() || !!friendInviteDM(id, channelId) || !!getChannel(channelId)?.guild_id;
  if (!ready()) await waitForDestination(ready, signal, useRelationshipStore, useStreamerMode);
  if (current() && friendInviteDM(id, channelId)) navigate(channelPath(null, channelId));
}
