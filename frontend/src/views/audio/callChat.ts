import type { Channel, Message } from "@/discord/types";
import { getChannel } from "@/stores/channel";
import { canReadHistory } from "@/stores/channelAccess";
import { defineStore, readJSON, touch, writeJSON } from "@/stores/core";
import { on, onDispatch } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId } from "@/stores/user";
import { hasFlag, isHistoryMessage, MessageFlags, MessageType } from "@/views/chat/constants";

const preferences = defineStore(() => ({ v: 0, account: "", disabled: new Set<string>() }));
const key = (account: string) => `CallChatToasts:${account}`;

on<{ user: { id: string } }>("READY", ({ user }) => {
  const ids = readJSON<unknown>(key(user.id), []);
  preferences.setState({ account: user.id, disabled: new Set(Array.isArray(ids) ? ids : []) });
});
on("LOGOUT", () => {
  const { account, disabled } = preferences.getState();
  if (account && disabled.size) writeJSON(key(account), []);
});

export const useCallChatEnabled = (id: string) => preferences((s) => !s.disabled.has(id));

export function setCallChatEnabled(account: string, id: string, enabled: boolean) {
  const state = preferences.getState();
  if (account !== getCurrentUserId() || state.account !== account) return;
  if (enabled) state.disabled.delete(id);
  else state.disabled.add(id);
  writeJSON(key(account), [...state.disabled]);
  touch(preferences);
}

const stageEvents = new Set<number>([MessageType.STAGE_START, MessageType.STAGE_END, MessageType.STAGE_TOPIC,
  MessageType.STAGE_SPEAKER, MessageType.STAGE_RAISE_HAND]);

function eligible(message: Message, guildId: Channel["guild_id"]) {
  return message.author && (!message.guild_id || message.guild_id === guildId) && isHistoryMessage(message) &&
    !hasFlag(message.flags, MessageFlags.LOADING) && !stageEvents.has(message.type);
}

export function watchCallChat(id: string, guildId: Channel["guild_id"], publish: (rows: Message[]) => void) {
  const { generation } = useLurkingStore.getState();
  let latest: Message[] = [];
  let frozen: Message[] | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = onDispatch(({ t, d }) => {
    if (t !== "MESSAGE_CREATE" && t !== "MESSAGE_UPDATE" && t !== "MESSAGE_DELETE" && t !== "MESSAGE_DELETE_BULK") return;
    const event = d as Message & { ids: string[] };
    if (event.channel_id !== id || generation !== useLurkingStore.getState().generation) return;
    if (t === "MESSAGE_CREATE") {
      if (!eligible(event, guildId) || preferences.getState().disabled.has(id) || !canReadHistory(getChannel(id)) ||
        latest.some((m) => m.id === event.id)) return;
      latest = [...latest.slice(-2), event];
      clearTimeout(timer);
      timer = setTimeout(() => {
        latest = [];
        if (!frozen) publish(latest);
      }, 10_000);
      if (!frozen) publish(latest);
      return;
    }
    function apply(rows: Message[]) {
      if (t === "MESSAGE_DELETE_BULK") return rows.filter((m) => !event.ids.includes(m.id));
      const index = rows.findIndex((m) => m.id === event.id);
      if (index < 0) return rows;
      if (t === "MESSAGE_UPDATE") {
        const next = { ...rows[index], ...event };
        if (eligible(next, guildId)) return rows.with(index, next);
      }
      return rows.toSpliced(index, 1);
    }
    const visible = frozen ?? latest;
    latest = apply(latest);
    if (frozen) {
      frozen = apply(frozen);
      if (!frozen.length) frozen = undefined;
    }
    if (visible !== (frozen ?? latest)) publish(frozen ?? latest);
  });
  return {
    freeze(value: boolean) {
      frozen = value ? latest : undefined;
      if (!value) publish(latest);
    },
    close() {
      clearTimeout(timer);
      off();
    },
  };
}
