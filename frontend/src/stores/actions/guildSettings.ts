import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { isProfileColor } from "@/utils/profileColors";
import { getChannel } from "../channel";
import { canViewGuildContent } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuild, isUnavailable } from "../guild";
import { getOfficialGuild } from "../officialMessages";
import { can } from "../permission";
import { api } from "./messages";

export type GuildSettingsPatch = Partial<Pick<Guild,
  | "name" | "description" | "icon" | "system_channel_id" | "system_channel_flags" | "default_message_notifications"
  | "rules_channel_id" | "public_updates_channel_id"
>> & { official_message_color?: number };

export function canSetSystemChannel(guildId: string, channel: Channel | undefined): boolean {
  return channel?.guild_id === guildId && channel.type === ChannelType.GUILD_TEXT && can(Permissions.VIEW_CHANNEL, channel);
}

export async function saveGuildSettings(guildId: string, patch: GuildSettingsPatch): Promise<void> {
  const guild = getGuild(guildId);
  if (!guild || isUnavailable(guildId) || !can(Permissions.MANAGE_GUILD, guild)) throw new Error(t("RW4lJz"));
  if (patch.official_message_color !== undefined) {
    if (!getOfficialGuild(guildId) || !canViewGuildContent(guildId)) throw new Error(t("RW4lJz"));
    if (!isProfileColor(patch.official_message_color)) throw new Error(t("2uQ6wZ"));
  }
  const community = guild.features.includes("COMMUNITY");
  if (community && patch.rules_channel_id === null) throw new Error(t("yjrZPl"));
  if (community && patch.public_updates_channel_id === null) throw new Error(t("ZMRwIh"));
  if (!community && (patch.public_updates_channel_id !== undefined ||
    (patch.rules_channel_id !== undefined && guild.rules_channel_id === undefined))) throw new Error(t("XpUuoU"));
  for (const id of [patch.system_channel_id, patch.rules_channel_id, patch.public_updates_channel_id]) {
    if (id != null && !canSetSystemChannel(guildId, getChannel(id))) throw new Error(t("XpUuoU"));
  }
  const saved = await api<Guild>("PATCH", `/guilds/${guildId}`, patch);
  const current = getGuild(guildId);
  if (!current) return;
  const update: Partial<Guild> = { id: guildId };
  for (const key of Object.keys(patch)) {
    if (key === "official_message_color") {
      if (current.official_message_color !== guild.official_message_color || !getOfficialGuild(guildId) || !canViewGuildContent(guildId)) continue;
      if (saved.id !== guildId || !isProfileColor(saved.official_message_color)) throw new Error(t("iLdiqY"));
    }
    update[key] = saved[key];
  }
  emit("GUILD_UPDATE", update);
}
