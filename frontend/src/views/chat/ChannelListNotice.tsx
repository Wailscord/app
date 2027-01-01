import { Button, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { PlusSmallIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { useUserGuildSettingsStore } from "@/stores/userGuildSettings";
import { setChannelListed } from "@/views/guilds/browseChannels";
import { isUnlistedChannel } from "@/views/menus/channelListActions";
import { settingError } from "@/views/settings/prefs";
import { WebPresenceNotice } from "@/views/webPresence/WebPresenceNotice";

function UnlistedNotice({ channel }: { channel: Channel }) {
  useUserGuildSettingsStore((state) => state.v);
  const unlisted = useAccess(() => isUnlistedChannel(channel));
  if (!unlisted || !channel.guild_id) return null;
  const { guild_id: guildId, id } = channel;
  return <div className="threadNotice">
    <Text variant="body-sm/normal">{t("iOWmmB")}</Text>
    <Button size="small" icon={PlusSmallIcon} onClick={() => void setChannelListed(guildId, id, true).catch(settingError)}>{t("ZtIlQo")}</Button>
  </div>;
}

export function ChannelListNotice({ channel }: { channel: Channel }) {
  return <WebPresenceNotice channel={channel}><UnlistedNotice channel={channel} /></WebPresenceNotice>;
}
