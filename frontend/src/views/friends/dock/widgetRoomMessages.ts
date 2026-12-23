import { useEffect } from "react";
import type { Message } from "@/discord/types";
import { getChannel, getCurrentUserId, getMessage, isThread, useUserStore } from "@/stores";
import { defineStore, touch } from "@/stores/core";
import { onDispatch } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { notificationChannel } from "@/views/inbox/center/notificationAccess";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { roomFor, visiblePeer } from "./widgetChannelAccess";

const usePreviews = defineStore(() => ({ v: 0, latest: new Map<string, Message>() }));

export function useRoomMessage(id: string, last?: string | null) {
  return usePreviews(s => {
    if (!last) return;
    const message = s.latest.get(id);
    if (message?.id === last) return message;
  });
}

function eligible(message: Message) {
  const channel = notificationChannel(message);
  if (!channel || channel.last_message_id !== message.id || isThread(channel) || !visiblePeer(message.author.id) ||
      getMessage(channel.id, message.id)) return false;
  const room = roomFor(channel, "messages");
  return !!room && (!!room.guild || message.author.id === getCurrentUserId() || room.recipients.some(user => user.id === message.author.id));
}

export function useMessageProjection() {
  const account = useUserStore(s => s.currentUserId);
  const auth = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  const hidden = useStreamerMode(hidePersonalInformation);
  useEffect(() => {
    if (!auth || !account || hidden) return;
    const { latest } = usePreviews.getState();
    const unsubscribe = onDispatch(({ t, d }) => {
      if (t !== "MESSAGE_CREATE" && t !== "MESSAGE_UPDATE" && t !== "MESSAGE_DELETE" && t !== "MESSAGE_DELETE_BULK" && t !== "CHANNEL_DELETE") return;
      if (auth !== useUserStore.getState().authSession || account !== getCurrentUserId() || generation !== useLurkingStore.getState().generation ||
          hidePersonalInformation(useStreamerMode.getState())) return;
      const payload = d as Message & { ids?: string[] };
      const id = t === "CHANNEL_DELETE" ? payload.id : payload.channel_id;
      const previous = latest.get(id);
      if (t === "MESSAGE_CREATE") {
        if (payload.id !== getChannel(id)?.last_message_id) return;
      } else if (!previous || (t !== "CHANNEL_DELETE" && payload.id !== previous.id && !payload.ids?.includes(previous.id))) return;
      latest.delete(id);
      const message = t === "MESSAGE_CREATE" ? payload : t === "MESSAGE_UPDATE" && previous ? { ...previous, ...payload } : undefined;
      if (message && eligible(message)) {
        latest.set(id, message);
        if (latest.size > 100) {
          const oldest = latest.keys().next();
          if (!oldest.done) latest.delete(oldest.value);
        }
      } else if (!previous) return;
      touch(usePreviews);
    });
    return () => {
      unsubscribe();
      if (!latest.size) return;
      latest.clear();
      touch(usePreviews);
    };
  }, [account, auth, generation, hidden]);
}
