import { useState } from "react";
import { ContextMenu, openContextMenu } from "@/components/common";
import type { Channel } from "@/discord/types";
import { BellIcon, BellSlashIcon } from "@/icons";
import { t } from "@/i18n";
import {
  isChannelMuted, isThread, MessageNotifications, resolvedMessageNotifications,
  ThreadMemberFlags, threadNotificationSetting, useChannel, useGuildSettings,
} from "@/stores";
import { notificationBellEntries } from "@/views/menus/notifications";
import { HeaderIcon } from "./HeaderIcon";

function NotificationMenu({ id, close }: { id: string; close: () => void }) {
  const channel = useChannel(id);
  useGuildSettings(channel?.guild_id);
  return <ContextMenu items={channel ? notificationBellEntries(channel) : []} onClose={close} aria-label={t("h850Ss")} />;
}

export function NotificationsButton({ channel }: { channel: Channel }) {
  const [open, setOpen] = useState(false);
  useGuildSettings(channel.guild_id);
  const all = isThread(channel)
    ? threadNotificationSetting(channel) === ThreadMemberFlags.ALL_MESSAGES
    : resolvedMessageNotifications(channel) === MessageNotifications.ALL_MESSAGES;
  const muted = !all || isChannelMuted(channel.guild_id, channel.id);
  return <HeaderIcon icon={muted ? BellSlashIcon : BellIcon} label={t("h850Ss")} selected={open} onClick={(event) => {
    setOpen(true);
    openContextMenu(event, (close) => <NotificationMenu id={channel.id} close={() => { setOpen(false); close(); }} />);
  }} />;
}
