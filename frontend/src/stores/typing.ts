import { readTypingStyle, type TypingStyle } from "@/discord/typingStyle";
import { defineStore, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { getCurrentUserId } from "./user";

export const TYPING_TIMEOUT_MS = 10_000;

interface TypingState extends Versioned {
  typing: Map<string, Map<string, ReturnType<typeof setTimeout>>>;
  styles: Map<string, TypingStyle>;
}

export const useTypingStore = defineStore<TypingState>(() => ({ v: 0, typing: new Map(), styles: new Map() }));

const state = () => useTypingStore.getState();
const EMPTY: string[] = [];
const cache = new Map<string, string[]>();

function stillTyping(userId: string) {
  for (const users of state().typing.values()) if (users.has(userId)) return true;
  return false;
}

function stop(channelId: string, userId: string): void {
  const users = state().typing.get(channelId);
  const timer = users?.get(userId);
  if (users == null || timer == null) return;
  clearTimeout(timer);
  users.delete(userId);
  if (users.size === 0) state().typing.delete(channelId);
  if (state().styles.has(userId) && !stillTyping(userId)) state().styles.delete(userId);
  cache.delete(channelId);
  touch(useTypingStore);
}

export function getTypingUsers(channelId: string): string[] {
  const users = state().typing.get(channelId);
  if (users == null) return EMPTY;
  let hit = cache.get(channelId);
  if (hit == null) {
    hit = [...users.keys()];
    cache.set(channelId, hit);
  }
  return hit;
}

export const useTypingUsers = (channelId: string) => useTypingStore(() => getTypingUsers(channelId));

on<{ channel_id: string; user_id: string; typing_indicator_style?: unknown }>("TYPING_START", (d) => {
  const style = readTypingStyle(d.typing_indicator_style);
  if (style) state().styles.set(d.user_id, style);
  else state().styles.delete(d.user_id);
  const users = state().typing.get(d.channel_id) ?? new Map();
  clearTimeout(users.get(d.user_id));
  const { channel_id, user_id } = d;
  users.set(user_id, setTimeout(() => emit("TYPING_STOP", { channel_id, user_id }), TYPING_TIMEOUT_MS));
  state().typing.set(d.channel_id, users);
  cache.delete(d.channel_id);
  touch(useTypingStore);
});

on<{ channel_id: string; user_id: string }>("TYPING_STOP", (d) => stop(d.channel_id, d.user_id));

on<{ channel_id: string; author?: { id: string } }>("MESSAGE_CREATE", (m) => {
  if (m.author != null) stop(m.channel_id, m.author.id);
});

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  for (const users of state().typing.values()) for (const t of users.values()) clearTimeout(t);
  state().typing.clear();
  state().styles.clear();
  cache.clear();
  touch(useTypingStore);
});

export function isTyping(channelId: string, userId: string = getCurrentUserId() ?? ""): boolean {
  return state().typing.get(channelId)?.has(userId) === true;
}
