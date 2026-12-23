import { Anchor, Text } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t, tx, type FormatValues, type MessageKey } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { isForumLike, isVoiceChannel } from "@/stores/channel";
import { useGuildExperimentBucket } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import type { PermissionName } from "@/utils/permissions";
import { openSettings } from "@/views/settings/store";

const hangoutWindow = murmurhash3("2026-02_hangout_window");
const roleDescriptions: Record<PermissionName, MessageKey> = {
  VIEW_CHANNEL: "ybTHLk",
  MANAGE_CHANNELS: "qfJnug",
  MANAGE_ROLES: "buo9uw",
  MANAGE_GUILD_EXPRESSIONS: "4vb3/6",
  CREATE_GUILD_EXPRESSIONS: "gkdHvH",
  VIEW_AUDIT_LOG: "0hx75i",
  VIEW_GUILD_ANALYTICS: "whVKhX",
  VIEW_CREATOR_MONETIZATION_ANALYTICS: "mut6NV",
  MANAGE_WEBHOOKS: "LczYqC",
  MANAGE_GUILD: "KoQe/G",
  CREATE_INSTANT_INVITE: "PCFOZa",
  CHANGE_NICKNAME: "b8B++j",
  MANAGE_NICKNAMES: "hTnlMb",
  KICK_MEMBERS: "hGBAnw",
  BAN_MEMBERS: "OqNY0/",
  MODERATE_MEMBERS: "T6bZsX",
  SEND_MESSAGES: "prvWKm",
  EMBED_LINKS: "ChoIiy",
  ATTACH_FILES: "/87mYH",
  ADD_REACTIONS: "FEYwX7",
  USE_EXTERNAL_EMOJIS: "POeVIu",
  USE_EXTERNAL_STICKERS: "AdXVhI",
  MENTION_EVERYONE: "ryj6N5",
  MANAGE_MESSAGES: "RXMG/+",
  PIN_MESSAGES: "LN/K3x",
  BYPASS_SLOWMODE: "S2ZE5c",
  MANAGE_OFFICIAL_MESSAGES: "pfEgBm",
  READ_MESSAGE_HISTORY: "rmHPFR",
  SEND_TTS_MESSAGES: "D6x8Nr",
  USE_APPLICATION_COMMANDS: "pJrJ35",
  USE_EXTERNAL_APPS: "mzLoDY",
  SEND_VOICE_MESSAGES: "pDuyi0",
  SEND_POLLS: "Xl6W+F",
  CONNECT: "3GCm/f",
  SPEAK: "y4MncF",
  STREAM: "6Z0j9v",
  USE_EMBEDDED_ACTIVITIES: "BEqU5H",
  USE_SOUNDBOARD: "fVE8y8",
  USE_EXTERNAL_SOUNDS: "qDpPtX",
  USE_VAD: "7CHjmc",
  PRIORITY_SPEAKER: "j66HgY",
  MUTE_MEMBERS: "PIhGA1",
  DEAFEN_MEMBERS: "FQr3+t",
  MOVE_MEMBERS: "SEe0Gp",
  REQUEST_TO_SPEAK: "yNE+Q5",
  ADMINISTRATOR: "UJxMrK",
  MANAGE_EVENTS: "SL+qgG",
  CREATE_EVENTS: "bQEFJZ",
  MANAGE_THREADS: "QAxIIt",
  CREATE_PUBLIC_THREADS: "ODCYj8",
  CREATE_PRIVATE_THREADS: "G/cc3l",
  SEND_MESSAGES_IN_THREADS: "C2ZPE3",
  SET_VOICE_CHANNEL_STATUS: "C6BzXx",
};

const channelDescriptions: Partial<Record<PermissionName, [channel: MessageKey, category: MessageKey]>> = {
  VIEW_CHANNEL: ["M2iEy3", "SzosGs"], MANAGE_CHANNELS: ["ydL28i", "KJ2JnG"], MANAGE_ROLES: ["hOMXOv", "TyyCMD"],
  MANAGE_WEBHOOKS: ["CYBZry", "K5+ZZ7"], CREATE_INSTANT_INVITE: ["q4g2aI", "3YFAAX"],
  SEND_MESSAGES: ["WQ6zpT", "IjeLuu"], EMBED_LINKS: ["XFFhA0", "7zlUay"], ATTACH_FILES: ["WK9r7F", "XREf9l"],
  ADD_REACTIONS: ["PVjR1Y", "pZT2Zh"], USE_EXTERNAL_EMOJIS: ["Qc5vOr", "mWAbK4"], USE_EXTERNAL_STICKERS: ["VF4fZZ", "39whJ4"],
  MENTION_EVERYONE: ["6IUSdt", "HOhg/B"], MANAGE_MESSAGES: ["SeA+G9", "5R9nYh"], PIN_MESSAGES: ["0l2EjL", "gmbD87"],
  BYPASS_SLOWMODE: ["Ha1xbw", "C4t1Xu"], MANAGE_OFFICIAL_MESSAGES: ["qEbw4W", "Pf0e/Q"],
  READ_MESSAGE_HISTORY: ["cuMfH0", "cJRv/g"], SEND_TTS_MESSAGES: ["CpakGz", "b7pc9U"], USE_APPLICATION_COMMANDS: ["ReG3gG", "D+qW0J"],
  SEND_VOICE_MESSAGES: ["BhEo9V", "gavGfv"], SEND_POLLS: ["ckKKIO", "18Ya7L"], CONNECT: ["HvG8uR", "stA0Hl"],
  SPEAK: ["568E6d", "iXhS6R"], STREAM: ["RY8rIc", "ryG0/J"], USE_EMBEDDED_ACTIVITIES: ["qinvMU", "maNzCO"],
  USE_EXTERNAL_APPS: ["czqMLp", "bgIY3H"], USE_SOUNDBOARD: ["GEi6Ym", "0kBp/0"], USE_VAD: ["s2eihY", "fUYPly"],
  PRIORITY_SPEAKER: ["UvB2KP", "8nIfDP"], MUTE_MEMBERS: ["LW5C9P", "bcuobK"], DEAFEN_MEMBERS: ["UAdIxo", "amZ5vn"],
  MOVE_MEMBERS: ["nSD1ah", "XmoyRD"], REQUEST_TO_SPEAK: ["uzlYFE", "T1lMSl"], MANAGE_THREADS: ["yvan0j", "S31soU"],
  CREATE_PUBLIC_THREADS: ["5SDtGB", "+M1yLj"], CREATE_PRIVATE_THREADS: ["Chg2zd", "hBS/zn"],
  SEND_MESSAGES_IN_THREADS: ["xHO6Me", "DlIVcN"], MANAGE_EVENTS: ["4pO/TY", "CP2sz4"], CREATE_EVENTS: ["sPoBLa", "XpibmC"],
};

const inThreads: Partial<Record<PermissionName, MessageKey>> = {
  SPEAK: "+VXsJI", STREAM: "AuEQEC", USE_SOUNDBOARD: "6eYqU1", USE_VAD: "3GJwsc", PRIORITY_SPEAKER: "0t6uSv",
  MUTE_MEMBERS: "KYDG2K", DEAFEN_MEMBERS: "d+i1nX", MOVE_MEMBERS: "cbdQy2",
};
const inForum: Partial<Record<PermissionName, MessageKey>> = {
  SEND_MESSAGES: "LG9VAi", READ_MESSAGE_HISTORY: "RqCc7i", USE_EMBEDDED_ACTIVITIES: "RyEwla", USE_EXTERNAL_APPS: "qPUPip",
  MANAGE_THREADS: "XLi/jG", SEND_MESSAGES_IN_THREADS: "XTnrPH",
};
const inStage: Partial<Record<PermissionName, MessageKey>> = {
  MANAGE_CHANNELS: "SDX669", MANAGE_ROLES: "hcw4mx", MENTION_EVERYONE: "rZn1oO", STREAM: "swJcN6",
  MUTE_MEMBERS: "EbvdH9", MOVE_MEMBERS: "bizKz6", SPEAK: "a8n741", USE_VAD: "BJKqsW",
};

export function channelDescription(channel: Channel, name: PermissionName, everyone: boolean, denied: boolean): MessageKey {
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  if (everyone && name === "VIEW_CHANNEL") return category ? "o/vBzj" : isVoiceChannel(channel) ? "ejL1Wo" : "3jG0Bo";
  if (name === "CONNECT") {
    if (channel.type === ChannelType.GUILD_STAGE_VOICE) return everyone ? "SOFNhP" : "G9+Qie";
    if (channel.type === ChannelType.GUILD_TEXT || isForumLike(channel)) return everyone ? "LsS8xT" : "QU/Rw8";
    if (everyone) return category ? "XcrieN" : "j4AyO8";
  }
  if (name === "CREATE_INSTANT_INVITE" && isVoiceChannel(channel)) return "lUCs1n";
  if (channel.type === ChannelType.GUILD_ANNOUNCEMENT) {
    if (name === "SEND_MESSAGES") return "WFwfSD";
    if (name === "MANAGE_MESSAGES") return "XRxOo0";
  }
  if (channel.type === ChannelType.GUILD_VOICE) {
    if (name === "MANAGE_CHANNELS") return "+gl2ne";
    if (name === "ADD_REACTIONS") return "xSSbIs";
    if (denied && name === "SEND_MESSAGES") return "Q1rwpr";
    if (denied && name === "READ_MESSAGE_HISTORY") return "Rx4pbJ";
  }
  if (channel.type === ChannelType.GUILD_STAGE_VOICE && inStage[name]) return inStage[name];
  if (channel.type === ChannelType.GUILD_FORUM && denied && name === "SEND_MESSAGES") return "zlXUVY";
  if (isForumLike(channel) && inForum[name]) return inForum[name];
  if ((channel.type === ChannelType.GUILD_TEXT || isForumLike(channel)) && inThreads[name]) return inThreads[name];
  return channelDescriptions[name]?.[category ? 1 : 0] ?? roleDescriptions[name];
}

const help: FormatValues = {
  helpCenterArticle: "https://support.discord.com/hc/articles/12612888127767",
  articleURL: "https://support.discord.com/hc/articles/360032008192",
  onClick: "keybinds",
  $link: (children, key, href) => href === "keybinds"
    ? <button type="button" className="guilds-inlineLink wc-focus-ring" key={key} onClick={() => openSettings("keybinds")}>{children}</button>
    : <Anchor key={key} href={href}>{children}</Anchor>,
  warningHook: (children, key) => <Text tag="span" key={key} color="text-feedback-critical" variant="body-sm/normal" className="channelPerm-warning">
    <CircleErrorIcon size="custom" width={14} height={14} />{children}
  </Text>,
};

export function usePermissionHelp(guildId: string, query: string) {
  const hangout = useGuildExperimentBucket(guildId, hangoutWindow) === 1;
  const term = query.trimStart().toLowerCase();
  return (name: PermissionName, title: string, description = roleDescriptions[name]) => {
    if (hangout && name === "SET_VOICE_CHANNEL_STATUS") description = "CYcJ6H";
    const values = name === "PRIORITY_SPEAKER" ? { ...help, keybind: t("DkSwJ2") } : help;
    if (term && !title.toLowerCase().includes(term) && !t(description, values).toLowerCase().includes(term)) return null;
    return tx(description, values);
  };
}
