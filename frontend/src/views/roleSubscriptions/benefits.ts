import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";

export function benefitChannelName(channel?: { name?: string | null; type: number }) {
  if (!channel) return `[${t("bz1PZX")}]`;
  const channelName = channel.name ?? "";
  if (channel.type === ChannelType.GUILD_VOICE) return t("bkpadO", { channelName });
  if (channel.type === ChannelType.GUILD_STAGE_VOICE) return t("TPPk2T", { channelName });
  return `#${channelName}`;
}
