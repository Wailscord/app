import { t, type MessageKey } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";
import { hasPermission, Permissions, type PermissionName } from "@/utils/permissions";

export function visiblePermissionDraft<T>(draft: Partial<Record<PermissionName, T>>, mask: bigint) {
  let filtered = draft;
  for (const key in draft) {
    const name = key as PermissionName;
    if (hasPermission(mask, Permissions[name])) continue;
    if (filtered === draft) filtered = { ...draft };
    delete filtered[name];
  }
  return filtered;
}

const labels: Record<PermissionName, MessageKey> = {
  CREATE_INSTANT_INVITE: "zJrgTG",
  KICK_MEMBERS: "pBNv6i",
  BAN_MEMBERS: "oTBA7N",
  ADMINISTRATOR: "PGvZqX",
  MANAGE_CHANNELS: "9qLtWs",
  MANAGE_GUILD: "QZRcfO",
  ADD_REACTIONS: "yEoJAr",
  VIEW_AUDIT_LOG: "fZgLpA",
  PRIORITY_SPEAKER: "BVK71i",
  STREAM: "FlNoSV",
  VIEW_CHANNEL: "uV83yi",
  SEND_MESSAGES: "S1VOwd",
  SEND_TTS_MESSAGES: "mMbwh7",
  MANAGE_MESSAGES: "6lU9xM",
  EMBED_LINKS: "969dEL",
  ATTACH_FILES: "3AS4UM",
  READ_MESSAGE_HISTORY: "l9ufaR",
  MENTION_EVERYONE: "Y78KGC",
  USE_EXTERNAL_EMOJIS: "+bxf3H",
  VIEW_GUILD_ANALYTICS: "rQJBE/",
  CONNECT: "S0W8Z5",
  SPEAK: "8w1tIR",
  MUTE_MEMBERS: "8EI30/",
  DEAFEN_MEMBERS: "9L47Fr",
  MOVE_MEMBERS: "YtjJPQ",
  USE_VAD: "08zAV7",
  CHANGE_NICKNAME: "dilOF6",
  MANAGE_NICKNAMES: "t+Ct5x",
  MANAGE_ROLES: "C8d+oG",
  MANAGE_WEBHOOKS: "/ADKmM",
  MANAGE_GUILD_EXPRESSIONS: "bbuXIn",
  USE_APPLICATION_COMMANDS: "nkoPOt",
  REQUEST_TO_SPEAK: "5kicT2",
  MANAGE_EVENTS: "HIgA5a",
  MANAGE_THREADS: "QKe7Q3",
  CREATE_PUBLIC_THREADS: "25rKnX",
  CREATE_PRIVATE_THREADS: "QwbTSa",
  USE_EXTERNAL_STICKERS: "ERNhYf",
  SEND_MESSAGES_IN_THREADS: "5QlVGy",
  USE_EMBEDDED_ACTIVITIES: "rLSGeh",
  MODERATE_MEMBERS: "+RL6pz",
  VIEW_CREATOR_MONETIZATION_ANALYTICS: "0lTLTv",
  USE_SOUNDBOARD: "Bco7NG",
  CREATE_GUILD_EXPRESSIONS: "HarVuP",
  CREATE_EVENTS: "qyjZua",
  USE_EXTERNAL_SOUNDS: "pwaVJ6",
  SEND_VOICE_MESSAGES: "WlWSBT",
  SET_VOICE_CHANNEL_STATUS: "VBwkUf",
  SEND_POLLS: "UMQ7Ww",
  USE_EXTERNAL_APPS: "TtA5rK",
  PIN_MESSAGES: "Y5BI39",
  BYPASS_SLOWMODE: "kqcjeV",
  MANAGE_OFFICIAL_MESSAGES: "Aj9ruN",
};

export function permissionLabel(name: PermissionName): string {
  const label = labels[name];
  return t(label === "dilOF6" ? refreshed(label, "XAa37W") : label);
}

const installation: Partial<Record<PermissionName, MessageKey>> = {
  SEND_MESSAGES: "T32rkC", SEND_TTS_MESSAGES: "Mg7bku", USE_EXTERNAL_EMOJIS: "BpBGZU",
  USE_EXTERNAL_STICKERS: "UeRs+b", USE_APPLICATION_COMMANDS: "shbR1a", SEND_VOICE_MESSAGES: "+8GStU",
  SEND_MESSAGES_IN_THREADS: "fTE74g", MANAGE_THREADS: "kEqgr7", MODERATE_MEMBERS: "7DgVBr",
};

export function installPermissionLabel(name: PermissionName) {
  const label = installation[name];
  return label ? t(label) : permissionLabel(name);
}

export function auditPermissionLabel(name: PermissionName, channel: boolean) {
  if (channel && name === "MANAGE_CHANNELS") return t("nAw15L");
  if (channel && name === "VIEW_CHANNEL") return t("W/A4Qp");
  return name === "SEND_VOICE_MESSAGES" || name === "MODERATE_MEMBERS" ? permissionLabel(name) : installPermissionLabel(name);
}
