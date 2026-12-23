import { applyHooks } from "@/extensions/hooks";
import { isFriend, isBlockedOrIgnored, useRelationshipStore } from "../relationship";
import { isLurkingGuild } from "../guild";
import { memberOf } from "../member";
import { getCurrentUserId, useUserStore } from "../user";
import { setting } from "../userSettings";
import { sendMessage } from "./messages";
import { openPrivateChannel } from "./misc";
import { restrictedServers } from "./privacy";

export function canMessageFromProfile(userId: string) {
  if (userId === getCurrentUserId() || isBlockedOrIgnored(userId)) return false;
  if (isFriend(userId)) return true;
  const restricted = restrictedServers("messages");
  return memberOf(userId).some((id) => !restricted.includes(id) && !isLurkingGuild(id)) ||
    !!useRelationshipStore.getState().gameFriends.get(userId)?.size && setting("privacy", "allowGameFriendDmsInDiscord") !== false;
}

export async function sendProfileReply(userId: string, content: string) {
  const { authSession } = useUserStore.getState();
  if (!canMessageFromProfile(userId)) throw new DOMException("Messages are unavailable", "AbortError");
  const channelId = await openPrivateChannel(userId, false, "UserProfileReplyPopout");
  if (useUserStore.getState().authSession !== authSession) throw new DOMException("The Discord session changed", "AbortError");
  if (!await sendMessage(channelId, applyHooks("message.content", content, { channelId }), { location: "user_profile" })) throw new Error("The reply was not sent");
}
