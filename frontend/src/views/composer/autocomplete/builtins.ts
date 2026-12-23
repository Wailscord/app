import { ChannelType, type Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { can, getChannel, getCurrentUser, isBlocked, isListedConversation, isPrivateChannel, setting } from "@/stores";
import type { CommandOption } from "@/stores/actions/composer";
import { channelBarrier } from "@/stores/channelAccess";
import { canSendMessages } from "@/stores/guildVerification";
import { useScheduledMessages } from "@/stores/scheduledMessages";
import { Permissions } from "@/utils/permissions";
import { useUIState } from "@/views/uiState";
import { messageLengthLimit } from "@/discord/nitroPerk";
import type { SlashCommand } from "./commands";
import { canModerate, moderationOptions } from "./moderationCommands";

const text = {
  shrug: ["JewOrS", (message) => `${message} ¯\\_(ツ)_/¯`.trim()],
  tableflip: ["EI80tw", (message) => `${message} (\u256f°\u25a1°)\u256f\ufe35 \u253b\u2501\u253b`.trim()],
  unflip: ["ETs6go", (message) => `${message} \u252c\u2500\u252cノ( º _ ºノ)`.trim()],
  tts: ["k+sw9g", (message) => message],
  me: ["RWTgNd", (message) => `_${message}_`],
  spoiler: ["D13pbc", (message) => `||${message}||`],
} satisfies Record<string, [MessageKey, (message: string) => string]>;

export type TextCommand = keyof typeof text;

const catalog = {
  gif: ["-16", "0vrCgJ"], leave: ["-15", "26C4oi"], schedule: ["-19", "Xw97sv"], sticker: ["-17", "GUH9II"],
  shrug: ["-1", "j5xUSW"], tableflip: ["-2", "nrQRce"], unflip: ["-3", "pnnn8e"], tts: ["-4", "jZcIid"],
  me: ["-5", "UGO8fU"], spoiler: ["-6", "v0eDdV"], nick: ["-7", "jiHfS/"], thread: ["-10", "t6ZAS0"],
  kick: ["-11", "03N0UL"], ban: ["-12", "HWuskv"], timeout: ["-13", "KkPcep"], msg: ["-14", "Dg8XZw"],
} as const;
export type BuiltinName = keyof typeof catalog;
const names = Object.keys(catalog) as BuiltinName[];

export function typedBuiltin(value: string) {
  const match = /^\s*\/(msg\b|\w+(?=\s|$|<@|@))/i.exec(value);
  if (!match) return;
  const key = match[1].toLowerCase();
  const name = names.find((candidate) => candidate === key);
  if (name) return { name, argument: value.slice(match[0].length).trim() };
}

export function isTextCommand(name: BuiltinName): name is TextCommand {
  return Object.hasOwn(text, name);
}

export function formatCommand(name: TextCommand, message: string) {
  if (!message && (name === "me" || name === "spoiler" || name === "tts")) throw new Error(t("JZJQL2"));
  return text[name][1](message);
}

function optionsFor(name: BuiltinName): CommandOption[] {
  if (isTextCommand(name)) return [{
    type: 3, name: "message", description: t(text[name][0]), required: name === "me" || name === "spoiler" || name === "tts",
  }];
  switch (name) {
    case "kick": case "ban": case "timeout": return moderationOptions(name);
    case "gif": case "sticker": return [{ type: 3, name: "query", description: t(name === "gif" ? "+9g3Du" : "hIbHm1"), required: true }];
    case "leave": return [{ type: 5, name: "silent", description: t("bq3JXs") }];
    case "nick": return [{ type: 3, name: "new_nick", description: t("WTSzVu"), max_length: 32 }];
  }
  const message = {
    type: 3, name: "message", required: true, description: t(name === "schedule" ? "WPXiIk" : name === "thread" ? "QXfSfU" : "oGUuOJ"),
    get max_length() { return messageLengthLimit(getCurrentUser()?.premium_type); },
  };
  if (name === "schedule") return [message];
  return [name === "thread" ? { type: 3, name: "name", description: t("TffOfY"), required: true, max_length: 100 }
    : { type: 6, name: "user", description: t("KmVq/D"), required: true }, message];
}

function canUseBuiltin(channel: Channel, name: BuiltinName) {
  const legacy = setting("textAndImages", "useLegacyChatInput") === true;
  if (legacy && !isTextCommand(name) && name !== "gif" && name !== "nick") return false;
  if (useUIState.getState().replies[channel.id] && !isTextCommand(name) && name !== "gif" && name !== "sticker") return false;
  if (useScheduledMessages.getState().drafts.has(channel.id) && (name === "tts" || (!isTextCommand(name) && name !== "gif" && name !== "sticker"))) return false;
  switch (name) {
    case "kick": case "ban": case "timeout": return canModerate(channel, name);
    case "tts": return !!channel.guild_id && setting("textAndImages", "enableTtsCommand") !== false && can(Permissions.SEND_TTS_MESSAGES, channel);
    case "nick": return !!channel.guild_id && (can(Permissions.CHANGE_NICKNAME, channel) || can(Permissions.MANAGE_NICKNAMES, channel));
    case "leave": return channel.type === ChannelType.GROUP_DM;
    case "thread": return (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT) &&
      can(Permissions.CREATE_PUBLIC_THREADS | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES_IN_THREADS, channel);
    default: return true;
  }
}

function writable(channel: Channel) {
  if (channelBarrier(channel, channel.guild_id ?? null)) return false;
  if (!isPrivateChannel(channel)) return canSendMessages(channel);
  const user = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  return isListedConversation(channel) && (channel.type !== ChannelType.DM || !user || !isBlocked(user));
}

export function requireBuiltin(channel: Channel, name: BuiltinName) {
  const current = getChannel(channel.id);
  if (!current || current.guild_id !== channel.guild_id || !writable(current) || !canUseBuiltin(current, name)) throw new Error(t("IYKTTc"));
  return current;
}

export function builtinCommands(channel: Channel, query: string): SlashCommand[] {
  if (!writable(channel)) return [];
  const matches: SlashCommand[] = [];
  for (const name of names) {
    if (!name.startsWith(query) || !canUseBuiltin(channel, name)) continue;
    const [id, key] = catalog[name];
    const description = t(key);
    const options = optionsFor(name);
    const root = { id, name, application_id: "-1", version: "1", type: 1, description, options };
    matches.push({ root, builtin: name, name, displayName: name, description, options, path: [] });
  }
  return matches;
}
