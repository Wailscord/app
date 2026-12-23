import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { blankPreset, officerRoles, presetCategory as category, type PresetChannel, type PresetRole } from "./guildPresets";

export interface HubPreset {
  id: string;
  code: string;
  label: string;
  image: string;
  channels: PresetChannel[];
  system_channel_id: string | null;
  roles?: PresetRole[];
}

const alternateHub = "883060064561299456";

export function hubCategories(channelId: string) {
  return channelId === alternateHub
    ? [{ value: 1, label: t("Z+MPN/") }, { value: 2, label: t("dV9uBr") }, { value: 3, label: t("xoHQcn") }, { value: 5, label: t("Ao41ri") }]
    : [{ value: 1, label: t("oNHFUL") }, { value: 2, label: t("V1i8nS") }, { value: 3, label: t("Z2ygQt") }, { value: 5, label: t("0Bg9La") }];
}

export function hubPresets(): HubPreset[] {
  const { GUILD_TEXT: text, GUILD_VOICE: voice } = ChannelType;
  const info = t("HY+vdA"), chat = t("yZIUVx"), voices = t("vcKDMv"), lounge = t("XS6gcJ");
  const questions = t("Qi0D7e"), resources = t("yZCzMa"), offTopic = t("AIszv8");
  const introductions = t("pIOigB"), general = t("ao2wxq");
  const talk = (last: string) => category("10", chat, text, ["11", introductions], ["12", general], [last, offTopic]);
  const rooms = category("20", voices, voice, ["21", lounge], ["22", t("LuNsNf", { number: 1 })], ["23", t("LuNsNf", { number: 2 })]);
  return [
    { id: "CREATE", label: t("WqJbLi"), image: "066ae632287e673f.svg", ...blankPreset },
    {
      id: "STUDY", code: "2JBhzzca2vfT", label: t("fYwSi2"), image: "fcd294a1cf81ecb9.svg", system_channel_id: "12",
      channels: [...category("00", info, text, ["01", t("3eM+Lh")], ["02", questions]), ...talk("12"), ...rooms],
    },
    {
      id: "SCHOOL_CLUB", code: "UMUbvRpRZhS6", label: t("mmFA51"), image: "c79b290f23c1f158.svg", system_channel_id: "12", roles: officerRoles(),
      channels: [
        ...category("00", t("VCAA/X"), text, ["01", t("GHQoEd")], ["02", t("nSsoSF")], ["03", resources]),
        ...category("10", t("mobYpC"), text, ["11", introductions], ["12", general], ["13", offTopic]),
        ...category("20", voices, voice, ["21", lounge], ["22", t("hi1Ykg")], ["22", t("vw8oaS")]),
      ],
    },
    {
      id: "CLASS", code: "r86WWBwTGspb", label: t("e5gFS3"), image: "18ae730f76491165.svg", system_channel_id: "12",
      channels: [...category("00", info, text, ["01", t("710tNh")], ["02", questions]), ...talk("13"), ...rooms],
    },
    {
      id: "SOCIAL", code: "AvvtXE3mfbCR", label: t("oOj7It"), image: "6ee8ddcd7c0ee180.svg", system_channel_id: "02",
      channels: [
        ...category("00", chat, text, ["01", introductions], ["02", general], ["03", offTopic], ["04", t("d4F8gP")]),
        ...category("10", voices, voice, ["11", t("CLWKNs")], ["12", t("g3qPRn")], ["13", t("yQZpe/")]),
      ],
    },
    {
      id: "MAJOR", code: "FhmfDR6Arvsc", label: t("9kly4U"), image: "098650665a6bc2a7.svg", system_channel_id: "12",
      channels: [...category("00", info, text, ["01", resources], ["02", questions]), ...talk("13"), ...rooms],
    },
    {
      id: "DORM", code: "fkq8xHfrGE58", label: t("ppGw/P"), image: "545cb4e2d337e31d.svg", system_channel_id: "12",
      channels: [
        ...category("00", info, text, ["01", t("b2+FCc")]), ...talk("13"),
        ...category("20", voices, voice, ["21", lounge], ["22", t("g3qPRn")], ["23", t("CLWKNs")]),
      ],
    },
  ];
}
