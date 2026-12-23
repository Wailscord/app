import { getChannel, isMessageRequest, SPAM } from "../channel";
import { emit } from "../dispatcher";
import { getCurrentUserId, useUserStore } from "../user";
import { confirmRequestAcceptance } from "../requests";
import { api } from "./messages";

export async function resolveMessageRequest(id: string, decision: "accept" | "decline", confirmed = false): Promise<boolean> {
  const account = getCurrentUserId();
  const login = useUserStore.getState().authSession;
  const request = getChannel(id);
  if (!account || !request || !isMessageRequest(request)) return false;
  if (decision === "accept" && !confirmed && confirmRequestAcceptance()) return false;
  try {
    const path = `/channels/${id}/recipients/@me`;
    if (decision === "accept") await api("PUT", path, { consent_status: 2 });
    else await api("DELETE", path);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return false;
    throw error;
  }
  if (account !== getCurrentUserId() || useUserStore.getState().authSession !== login) return false;
  const channel = getChannel(id);
  if (!channel || !isMessageRequest(channel)) return decision === "accept" ? channel != null : channel == null;
  if (decision === "accept") {
    const flags = channel.flags ?? 0;
    emit("CHANNEL_UPDATE", { ...channel, is_message_request: false, is_message_request_timestamp: null, is_spam: false, flags: flags - (flags & SPAM) });
  } else {
    emit("CHANNEL_DELETE", channel);
  }
  return true;
}
