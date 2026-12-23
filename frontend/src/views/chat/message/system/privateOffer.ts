import { useMemo } from "react";
import type { Channel, Message } from "@/discord/types";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { codedLinkSession } from "@/stores/codedLinks";
import { useLurkingStore } from "@/stores/lurking";
import { getMessage, useMessage } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { getSelectedChannelId, useSelectedChannelId } from "@/stores/selected";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { MessageType } from "../../constants";
import { messageRestriction } from "../../restrictions";
import { directMessagePeer } from "./friendAcceptedCopy";

type Kind = typeof MessageType.PREMIUM_GROUP_INVITE | typeof MessageType.PREMIUM_REFERRAL;
export interface PrivateOffer {
  id: string; sender: string; recipient: string; sent: boolean; current(): boolean;
}

export function privateOffer(message: Message, channel: Channel, kind: Kind): PrivateOffer | undefined {
  const peer = directMessagePeer(message, channel)?.id, account = getCurrentUserId();
  const id = message.content, sender = message.author.id, sent = sender === account;
  if (!snowflake(peer) || !snowflake(account) || message.type !== kind || !snowflake(id)) return;
  const session = codedLinkSession();
  function current() {
    const gateway = useLurkingStore.getState();
    return !session.aborted && gateway.connected && !!gateway.sessionId && !!useUserStore.getState().authSession &&
      getCurrentUserId() === account && getSelectedChannelId() === channel.id && !hidePersonalInformation(useStreamerMode.getState()) &&
      getMessage(channel.id, message.id) === message && message.type === kind && message.content === id && message.author.id === sender &&
      directMessagePeer(message, channel)?.id === peer && canReadHistory(channel) && !messageRestriction(message);
  }
  if (current()) return { id, sender, recipient: sent ? peer : account, sent, current };
}

export function usePrivateOffer<T>(message: Message, channel: Channel, resolve: (message: Message, channel: Channel) => T) {
  const auth = useUserStore((s) => s.authSession);
  const connection = useLurkingStore((s) => s.connected && s.sessionId ? s.generation : null);
  const hidden = useStreamerMode(hidePersonalInformation);
  const selected = useSelectedChannelId() === channel.id;
  const original = useMessage(channel.id, message.id);
  const peer = useAccess(() => canReadHistory(channel) && directMessagePeer(message, channel)?.id);
  const visible = useRelationshipStore(() => !messageRestriction(message) && !!directMessagePeer(message, channel));
  return useMemo(() => auth && connection !== null && !hidden && selected && original === message && peer && visible
    ? resolve(message, channel) : undefined, [message, channel, auth, connection, hidden, selected, original, peer, visible, resolve]);
}
