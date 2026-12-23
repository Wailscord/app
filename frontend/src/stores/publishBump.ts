import { ChannelType, type Message } from "@/discord/types";
import { hasFlag, MessageFlags } from "@/views/chat/constants";
import { publishPermissions, publishState } from "@/views/chat/message/publishing";
import { getChannel } from "./channel";
import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import type { ClientMessage } from "./message";
import { can } from "./permission";
import { getCurrentUserId } from "./user";

const KEY = "ChannelFollowingBumpChannels";
const useBumps = defineStore<Versioned & { messages: Set<string> }>(() => ({ v: 0, messages: new Set() }));
const hidden = () => new Set(readJSON<string[]>(KEY, []));

on<ClientMessage>("MESSAGE_CREATE", (message) => {
  const channel = getChannel(message.channel_id);
  if (channel?.type !== ChannelType.GUILD_ANNOUNCEMENT || publishState(message, channel) !== "publish" || hidden().has(channel.id) ||
    !can(publishPermissions(message.author.id === getCurrentUserId()), channel)) return;
  useBumps.getState().messages.add(message.id);
  touch(useBumps);
});
on<Partial<Message> & { id: string }>("MESSAGE_UPDATE", ({ id, flags }) => { if (hasFlag(flags, MessageFlags.CROSSPOSTED)) dismissPublishBump(id); });

export function dismissPublishBump(messageId: string) {
  if (useBumps.getState().messages.delete(messageId)) touch(useBumps);
}

export function clearPublishBumps() {
  const { messages } = useBumps.getState();
  if (!messages.size) return;
  messages.clear();
  touch(useBumps);
}

export function hidePublishBumps(channelId: string) {
  writeJSON(KEY, [...hidden().add(channelId)]);
  clearPublishBumps();
}

export const usePublishBump = (messageId: string) => useBumps(({ messages }) => messages.has(messageId));
