import { ChannelType } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel, isPrivateChannel } from "@/stores/channel";
import { useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { canJoinCall } from "./calls";
import { streamConnection } from "./liveVoice";

function joinedCall(id: string) {
  const channel = getChannel(id);
  if (!channel || !isPrivateChannel(channel) || (channel.type === ChannelType.GROUP_DM && channel.application_id != null) ||
    getLocalVoiceState(null)?.channel_id !== id || !canJoinCall(channel)) return;
  const call = useVoiceStateStore.getState().calls.get(id);
  if (!call?.message_id || call.unavailable) return;
  return call.message_id;
}

export function callRegionAction(id: string) {
  const message = joinedCall(id);
  const connection = message && streamConnection(id);
  const { authSession } = useUserStore.getState();
  if (!connection || !authSession) return;
  const peers = dmRecipientIds(getChannel(id));
  const current = () => {
    if (connection.signal.aborted || streamConnection(id)?.signal !== connection.signal ||
      useUserStore.getState().authSession !== authSession || joinedCall(id) !== message) return false;
    const now = dmRecipientIds(getChannel(id));
    if (peers.size !== now.size) return false;
    for (const peer of peers) if (!now.has(peer)) return false;
    return true;
  };
  return async (region: string) => {
    if (!current()) return;
    try {
      await privatePanelSession(current).request("PATCH", `/channels/${id}/call`, { region });
    } catch (error) {
      if (current() && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("4P+Xgt"), { kind: "error" });
    }
  };
}
