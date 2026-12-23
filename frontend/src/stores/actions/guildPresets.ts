import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { DEFAULT_EVERYONE, Permissions } from "@/utils/permissions";

export interface PresetChannel {
  id: string;
  name: string;
  parent_id: string | null;
  type: ChannelType;
}

export interface PresetRole {
  id: string;
  name: string;
  permissions: string;
  mentionable?: boolean;
  hoist?: boolean;
  color?: number;
}

export interface GuildPreset {
  id: "CREATE" | "GAMING" | "FRIENDS" | "STUDY" | "SCHOOL_CLUB" | "LOCAL_COMMUNITY" | "CREATORS";
  code: string;
  label: string;
  channels: PresetChannel[];
  system_channel_id: string | null;
  roles?: PresetRole[];
}

export const blankPreset = { code: "2TffvPucqHkN", channels: [], system_channel_id: null };

const officers = DEFAULT_EVERYONE | Permissions.MANAGE_ROLES | Permissions.MANAGE_CHANNELS | Permissions.KICK_MEMBERS |
  Permissions.BAN_MEMBERS | Permissions.MANAGE_NICKNAMES | Permissions.MANAGE_GUILD_EXPRESSIONS | Permissions.MANAGE_MESSAGES | Permissions.SEND_TTS_MESSAGES;

export const officerRoles = (): PresetRole[] => [
  { id: "00", name: "@everyone", permissions: DEFAULT_EVERYONE.toString() },
  { id: "01", name: "officers (example)", permissions: officers.toString(), mentionable: true, hoist: true, color: 3066993 },
];

export function presetCategory(id: string, name: string, type: ChannelType, ...children: [string, string][]): PresetChannel[] {
  const channels: PresetChannel[] = [{ id, name, type: ChannelType.GUILD_CATEGORY, parent_id: null }];
  for (const [childId, childName] of children) channels.push({ id: childId, name: childName, parent_id: id, type });
  return channels;
}

export function guildPresets(): GuildPreset[] {
  const text = t("mobYpC");
  const voice = t("vcKDMv");
  const info = t("VCAA/X");
  const general = t("ao2wxq");
  const welcome = t("GHQoEd");
  const announcements = t("nSsoSF");
  const lounge = t("XS6gcJ");
  const clubChannels = () => [
    ...presetCategory("00", info, ChannelType.GUILD_TEXT, ["01", welcome], ["02", announcements], ["03", t("yZCzMa")]),
    ...presetCategory("10", text, ChannelType.GUILD_TEXT, ["11", general], ["12", t("z3KWvu")], ["13", t("AIszv8")]),
  ];
  return [
    { id: "CREATE", label: t("H3+6BK"), ...blankPreset },
    {
      id: "GAMING", code: "hvtBQMfw6uSJ", label: t("wdOb3H"), system_channel_id: "01",
      channels: [
        ...presetCategory("00", text, ChannelType.GUILD_TEXT, ["01", general], ["02", t("C3TN93")]),
        ...presetCategory("10", voice, ChannelType.GUILD_VOICE, ["11", t("a7GzD9")], ["12", t("2COskX")]),
      ],
    },
    {
      id: "FRIENDS", code: "hgM48av5Q69A", label: t("OVHBtf"), system_channel_id: "01",
      channels: [
        ...presetCategory("00", text, ChannelType.GUILD_TEXT, ["01", general], ["02", t("cd5smO")], ["03", t("OcnR8/")]),
        ...presetCategory("10", voice, ChannelType.GUILD_VOICE, ["11", lounge], ["12", t("5aYFRm")]),
      ],
    },
    {
      id: "STUDY", code: "FbwUwRp4j8Es", label: t("fYwSi2"), system_channel_id: "11",
      channels: [
        ...presetCategory("00", info, ChannelType.GUILD_TEXT, ["01", welcome], ["02", t("3eM+Lh")]),
        ...presetCategory("10", text, ChannelType.GUILD_TEXT, ["11", general], ["12", t("YjGYMD")], ["13", t("MBCSqb")], ["14", t("AIszv8")]),
        ...presetCategory("20", voice, ChannelType.GUILD_VOICE, ["21", lounge], ["22", t("LuNsNf", { number: 1 })], ["23", t("LuNsNf", { number: 2 })]),
      ],
    },
    {
      id: "SCHOOL_CLUB", code: "Ctg7PUHcQmZu", label: t("mmFA51"), system_channel_id: "11",
      channels: [
        ...clubChannels(),
        ...presetCategory("20", voice, ChannelType.GUILD_VOICE, ["21", lounge], ["22", t("hi1Ykg")], ["22", t("vw8oaS")]),
      ],
      roles: officerRoles(),
    },
    {
      id: "LOCAL_COMMUNITY", code: "64UDvRNCC52Y", label: t("8EUbzl"), system_channel_id: "11",
      channels: [
        ...clubChannels(),
        ...presetCategory("20", voice, ChannelType.GUILD_VOICE, ["21", lounge], ["22", t("3xFaKk")]),
      ],
    },
    {
      id: "CREATORS", code: "6exdzMgjZgah", label: t("+HJio+"), system_channel_id: "11",
      channels: [
        ...presetCategory("00", info, ChannelType.GUILD_TEXT, ["01", welcome], ["02", announcements]),
        ...presetCategory("10", text, ChannelType.GUILD_TEXT, ["11", general], ["12", t("FvD6y/")], ["13", t("DmviYc")]),
        ...presetCategory("20", voice, ChannelType.GUILD_VOICE, ["21", lounge], ["22", t("g/Jx6Y")], ["23", t("5aYFRm")]),
      ],
    },
  ];
}
