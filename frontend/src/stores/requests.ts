import { ChannelType, type Channel } from "@/discord/types";
import { getChannel, isSpamRequest } from "./channel";
import { useDataRestrictions } from "./dataRestrictions";
import { getCurrentUser, useUserStore } from "./user";

export function restrictedRequest(channel: Channel): boolean {
  if (channel.type !== ChannelType.DM) return false;
  const current = getChannel(channel.id) ?? channel;
  if (!current.is_message_request || isSpamRequest(current) || !(useDataRestrictions.getState().teenDefaults & 4)) return false;
  const status = getCurrentUser()?.age_verification_status;
  return status !== 3 && status !== 4;
}

export function confirmRequestAcceptance() {
  return getCurrentUser()?.nsfw_allowed === false && useUserStore.getState().countryCode === "GB";
}
