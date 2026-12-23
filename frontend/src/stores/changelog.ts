import type { Channel, Message } from "@/discord/types";
import { MessageType } from "@/views/chat/constants";
import { isSystemDM } from "./channel";
import { defineStore } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

export const changelogUser = "1232523165893132288";

export function isChangelogDM(channel: Channel) {
  return (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) === changelogUser && isSystemDM(channel);
}

export function isChangelogMessage(message: Message, channel: Channel) {
  return message.type === MessageType.CHANGELOG && message.channel_id === channel.id &&
    message.author?.id === changelogUser && !message.webhook_id && isChangelogDM(channel);
}

export type ChangelogRequest = { account: string; manual: boolean; date?: string };
export const useChangelog = defineStore(() => ({ v: 0, request: null as ChangelogRequest | null, latestId: null as string | null }));

on<ReadyPayload>("READY", ({ user }) => {
  useChangelog.setState(({ v }) => ({ v: v + 1, request: { account: user.id, manual: false }, latestId: null }));
});
on(["AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useChangelog.setState(({ v }) => ({ v: v + 1, request: null })));

export function openChangelog(date?: string) {
  const account = getCurrentUserId();
  const { request } = useChangelog.getState();
  if (!account || request?.manual && request.account === account && request.date === date) return;
  useChangelog.setState({ request: { account, manual: true, date } });
}
