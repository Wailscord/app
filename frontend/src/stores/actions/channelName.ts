import { ChannelType } from "@/discord/types";

export function channelNameInput(name: string, type: ChannelType) {
  switch (type) {
    case ChannelType.PUBLIC_THREAD:
    case ChannelType.PRIVATE_THREAD:
    case ChannelType.ANNOUNCEMENT_THREAD:
    case ChannelType.MEDIA_THREAD:
      return name.replaceAll(/\r\n|[\r\n]/g, " ");
    case ChannelType.GUILD_TEXT:
    case ChannelType.GUILD_ANNOUNCEMENT:
    case ChannelType.GUILD_FORUM:
    case ChannelType.GUILD_MEDIA:
    case ChannelType.GUILD_APP:
      return name.replaceAll(/[\s~-]+/g, "-").replace(/^-+/, "").replaceAll(/[\\'!"#$%&()*+,./:;<=>?@[\]^\x60{|}~]/g, "").toLowerCase();
    default: return name;
  }
}
