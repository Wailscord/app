import { useState } from "react";
import { ContextMenu, Popout } from "@/components/common";
import { usePhone } from "@/platform/phone";
import type { Channel } from "@/discord/types";
import { BellIcon, BellSlashIcon } from "@/icons";
import { t } from "@/i18n";
import {
  isChannelMuted, isThread, MessageNotifications, resolvedMessageNotifications,
  ThreadMemberFlags, threadNotificationSetting, useChannel, useGuild, useGuildSettings,
} from "@/stores";
import { updateChannelOverrideSettings } from "@/stores/actions/channels";
import { notificationBellEntries, report } from "@/views/menus/notifications";
import { HeaderIcon } from "./HeaderIcon";

function NotificationMenu({ id, close }: { id: string; close: () => void }) {
  const channel = useChannel(id);
  const phone = usePhone();
  useGuildSettings(channel?.guild_id);
  return <ContextMenu inline={!phone} items={channel ? notificationBellEntries(channel) : []} onClose={close} aria-label={t(channel && isThread(channel) ? "1NBjqb" : "Xm41aV")} />;
}

export function NotificationsButton({ channel }: { channel: Channel }) {
  const [open, setOpen] = useState(false);
  const guild = useGuild(channel.guild_id);
  useGuildSettings(channel.guild_id);
  if (guild?.joined_at === null) return null;
  const thread = isThread(channel);
  const muted = isChannelMuted(channel.guild_id, channel.id);
  const silent = thread ? threadNotificationSetting(channel) === ThreadMemberFlags.NO_MESSAGES
    : muted || resolvedMessageNotifications(channel) !== MessageNotifications.ALL_MESSAGES;
  return <Popout shouldShow={open} onRequestClose={() => setOpen(false)} align="right" animation="none" autoInvert={false}
    renderPopout={({ closePopout }) => <NotificationMenu id={channel.id} close={closePopout} />}>
    <HeaderIcon icon={silent ? BellSlashIcon : BellIcon} label={t("h850Ss")} selected={open} aria-haspopup="menu" onClick={(event) => {
      if (event.shiftKey && !thread && channel.guild_id) report(updateChannelOverrideSettings(channel.guild_id, channel.id, { muted: !muted }));
      else setOpen(!open);
    }} />
  </Popout>;
}
