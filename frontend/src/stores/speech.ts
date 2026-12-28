import type { Message, User } from "@/discord/types";
import { getLocale, t } from "@/i18n";
import { getRoute, onRouteChange } from "@/router";
import { TIMESTAMP_STYLES } from "@/utils/dates";
import { displayName } from "@/utils/names";
import { useAudio } from "@/views/audio/media";
import { MessageType } from "@/views/chat/constants";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { getChannel, isHiddenConversation, isThread } from "./channel";
import { channelBarrier } from "./channelAccess";
import { defineStore, readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getRole } from "./guild";
import { getMember } from "./member";
import { getMessage } from "./message";
import { getRelationship, isBlockedOrIgnored } from "./relationship";
import { getSelectedChannelId, isSideThread, useSelectedChannelStore } from "./selected";
import { getUser } from "./user";

export const useSpeechStore = defineStore(() => {
  const rate = readJSON<{ speechRate?: number }>("TTSStore", {})?.speechRate;
  return { v: 0, speechRate: typeof rate === "number" && rate >= 0 && rate <= 10 ? rate : 1, previewing: false };
});

export function setSpeechRate(speechRate: number) {
  writeJSON("TTSStore", { speechRate });
  useSpeechStore.setState({ speechRate });
}

export function speechSupported() {
  return typeof window !== "undefined" && window.speechSynthesis != null && typeof SpeechSynthesisUtterance !== "undefined";
}

export function isViewingChannel(channelId: string) {
  const selected = getSelectedChannelId();
  const route = getRoute();
  if (route.name !== "channel") return false;
  if (selected === channelId || isSideThread(channelId)) return true;
  if (!selected || route.channelId !== selected || route.threadId !== channelId) return false;
  const thread = getChannel(channelId);
  return thread != null && isThread(thread) && thread.parent_id === selected;
}

function speechMuted() {
  const stream = useStreamerMode.getState();
  return useAudio.getState().deafened || (stream.enabled && (stream.disableSounds || stream.disableNotifications || stream.hidePersonalInformation));
}

export function canSpeakMessage(message: Message) {
  if (!speechSupported() || speechMuted() || !message.content?.trim() || isBlockedOrIgnored(message.author.id)) return false;
  const channel = getChannel(message.channel_id);
  return channel != null && !isHiddenConversation(channel) && !channelBarrier(channel, channel.guild_id ?? null);
}

function spokenText(message: Message) {
  const guildId = getChannel(message.channel_id)?.guild_id;
  function name(user: User | undefined) {
    if (!user || isBlockedOrIgnored(user.id)) return t("sKdZ6U");
    return displayName(user, getMember(guildId, user.id), guildId == null ? getRelationship(user.id) : null);
  }
  const body = message.content
    .replaceAll(/\|\|[\s\S]+?\|\|/g, t("F+x38C"))
    .replaceAll(/<@!?(\d+)>/g, (_, id: string) => name(getUser(id)))
    .replaceAll(/<@&(\d+)>/g, (_, id: string) => (guildId && getRole(guildId, id)?.name) || t("YV4F/n"))
    .replaceAll(/<#(\d+)>/g, (_, id: string) => {
      const c = getChannel(id);
      return c?.name && c.guild_id === guildId && !channelBarrier(c, guildId ?? null) ? c.name : t("J90oLW");
    })
    .replaceAll(/<a?:(\w+):\d+>/g, `${t("sMOuuS")} $1`)
    .replaceAll(/<\/([^<>:]+):\d+>/g, "/$1")
    .replaceAll(/<t:(-?\d{1,12})(?::([a-zA-Z]))?>/g, (_, seconds: string, style: string) =>
      (TIMESTAMP_STYLES[style] ?? TIMESTAMP_STYLES.f)(new Date(Number(seconds) * 1000)));
  const username = name(message.author);
  let reply = message.referenced_message;
  const ref = message.message_reference;
  if (message.type === MessageType.REPLY && reply === undefined && ref?.message_id) {
    reply = getMessage(ref.channel_id ?? message.channel_id, ref.message_id);
  }
  const text = message.type === MessageType.REPLY && reply?.author
    ? t("Ix4H+j", { username, body, replyUsername: name(reply.author) }) : t("uIj77/", { username, body });
  const safe = hideInstantInvites(useStreamerMode.getState()) ? redactInvites(text) : text;
  return safe.replaceAll(/https?:\/\/[^\s<>]+/gi, (url) => URL.parse(url)?.hostname.replace(/^www\./i, "") ?? "");
}

const recent: string[] = [];
const pending = new Map<SpeechSynthesisUtterance, { message: Message; automatic: boolean }>();
let preview: SpeechSynthesisUtterance | undefined;

export function stopSpeech() {
  pending.clear();
  if (preview) {
    preview = undefined;
    useSpeechStore.setState({ previewing: false });
  }
  window.speechSynthesis.cancel();
}

function localVoice() {
  const locale = getLocale();
  const language = locale.split("-")[0];
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.localService && v.lang === locale)
    ?? voices.find((v) => v.localService && (v.lang === language || v.lang.startsWith(`${language}-`)))
    ?? voices.find((v) => v.localService);
}

export function previewAvailable() {
  return speechSupported() && !speechMuted() && localVoice() != null;
}

export function subscribePreview(listener: () => void) {
  const engine = window.speechSynthesis;
  const offAudio = useAudio.subscribe(listener);
  const offStreamer = useStreamerMode.subscribe(listener);
  engine.addEventListener("voiceschanged", listener);
  return () => {
    engine.removeEventListener("voiceschanged", listener);
    offAudio();
    offStreamer();
  };
}

function utterance(text: string) {
  const voice = localVoice();
  if (!voice) return;
  const speech = new SpeechSynthesisUtterance(text);
  speech.voice = voice;
  speech.lang = voice.lang;
  speech.rate = Math.max(0.1, useSpeechStore.getState().speechRate);
  return speech;
}

export function stopPreview() {
  if (preview) stopSpeech();
}

export function previewSpeech() {
  if (!speechSupported() || speechMuted()) return;
  const speech = utterance(t("PKaNJL"));
  if (!speech) return;
  stopSpeech();
  preview = speech;
  useSpeechStore.setState({ previewing: true });
  speech.onend = speech.onerror = () => {
    if (preview !== speech) return;
    preview = undefined;
    useSpeechStore.setState({ previewing: false });
  };
  window.speechSynthesis.speak(speech);
}

export function speakMessage(message: Message, automatic: boolean) {
  if (automatic && (recent.includes(message.id) || pending.size >= 10)) return;
  if (!canSpeakMessage(message)) return;
  let text = spokenText(message);
  if (automatic && text.length > 200) {
    const space = text.lastIndexOf(" ", 200);
    text = text.slice(0, space > 0 ? space : 200);
  }
  const speech = utterance(text);
  if (!speech) return;
  if (automatic) {
    recent.push(message.id);
    if (recent.length > 10) recent.shift();
  } else stopSpeech();
  pending.set(speech, { message, automatic });
  speech.onend = speech.onerror = () => pending.delete(speech);
  window.speechSynthesis.speak(speech);
}

export function checkSpeech(allowed?: (message: Message) => boolean) {
  for (const { message, automatic } of pending.values()) {
    if (!canSpeakMessage(message) || (automatic && allowed && !allowed(message))) return stopSpeech();
  }
}

function resetSpeech() {
  recent.length = 0;
  if (pending.size || preview) stopSpeech();
}

on(["LOGOUT", "READY"], resetSpeech);
on("CHANNEL_SPOILER_AGREE_CLEAR", () => checkSpeech());
on<{ id: string }>("MESSAGE_DELETE", ({ id }) => {
  for (const { message } of pending.values()) if (message.id === id) return stopSpeech();
});
on<{ ids: string[] }>("MESSAGE_DELETE_BULK", ({ ids }) => {
  for (const { message } of pending.values()) if (ids.includes(message.id)) return stopSpeech();
});

export function watchSpeech() {
  if (speechSupported()) window.speechSynthesis.getVoices();
  function selectionChanged() {
    for (const { message } of pending.values()) if (!isViewingChannel(message.channel_id)) return stopSpeech();
  }
  function muteChanged() {
    if ((pending.size || preview) && (speechMuted() || hideInstantInvites(useStreamerMode.getState()))) stopSpeech();
  }
  const offs = [
    useSelectedChannelStore.subscribe(selectionChanged), onRouteChange(selectionChanged),
    useAudio.subscribe(muteChanged), useStreamerMode.subscribe(muteChanged),
  ];
  return () => {
    for (const off of offs) off();
    resetSpeech();
  };
}
