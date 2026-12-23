import type { RefObject } from "react";
import { AnchoredLayer, ContextMenu, type MenuEntry, type MenuPosition } from "@/components/common";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t } from "@/i18n";
import { ChatMarkUnreadIcon, CheckmarkLargeIcon } from "@/icons";
import { getChannel, isThread, useGuildSettings } from "@/stores";
import { canMarkMessageUnread, markMessageUnread } from "@/views/chat/message/actions";
import { channelMuteEntry, channelNotificationEntry, guildMuteEntry, notificationBellEntries, report } from "@/views/menus/notifications";
import { useSaveMenu } from "@/views/saved/ReminderMenu";
import type { NotificationItem } from "./notificationFeed";

export type RowMenu = { kind: "context"; position: MenuPosition } | { kind: "bookmark" | "settings"; anchor: RefObject<HTMLButtonElement> };

interface MenuProps {
  menu: RowMenu;
  item: NotificationItem;
  channel: Channel;
  channelName: string;
  resolve: () => Message | undefined;
  markRead: () => void;
  close: () => void;
}

function BookmarkMenu({ item, channel, resolve, close }: MenuProps) {
  const entries = useSaveMenu(item.message, channel, { source: "notifications_inbox", canSave: () => resolve() != null });
  return <ContextMenu inline items={entries} aria-label={t("mJ3P0N")} onClose={close} />;
}

function settings(channel: Channel, name: string, context: boolean): MenuEntry[] {
  if (isThread(channel)) {
    if (!context) return notificationBellEntries(channel);
    const levels = channelNotificationEntry(channel);
    return [{ type: "group", items: [channelMuteEntry(channel)] }, { type: "group", items: levels ? [levels] : [] }];
  }
  const mute = channelMuteEntry(channel, channel.type === ChannelType.DM && name ? `@${name}` : undefined);
  const entries: MenuEntry[] = [{ type: "group", items: [mute] }];
  if (!context && channel.guild_id) entries.push({ type: "group", items: [guildMuteEntry(channel.guild_id)] });
  const levels = channelNotificationEntry(channel);
  if (levels?.type === "item" && levels.children) entries.push(...levels.children);
  return entries;
}

function ChannelMenu({ menu, item, channel, channelName, resolve, markRead, close }: MenuProps) {
  useGuildSettings(channel.guild_id);
  const context = menu.kind === "context";
  const entries = settings(channel, channelName, context);
  if (context) {
    const mark: MenuEntry = item.unread
      ? { type: "item", id: "mark-read", label: t("e6RscS"), icon: CheckmarkLargeIcon, action: markRead }
      : { type: "item", id: "mark-unread", label: t("RpE9k7"), icon: ChatMarkUnreadIcon, disabled: !canMarkMessageUnread(item.message),
        action: () => report(markMessageUnread(channel, item.message.id, resolve)) };
    entries.unshift({ type: "group", items: [mark] });
  }
  return <ContextMenu items={entries} inline={!context} position={context ? menu.position : undefined} onClose={close}
    aria-label={t(!context && isThread(channel) ? "1NBjqb" : "Xm41aV")} />;
}

export function NotificationRowMenu(props: MenuProps) {
  const { menu, channel, resolve, close } = props;
  const guard = (event: React.SyntheticEvent) => {
    if (getChannel(channel.id) === channel && resolve()) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  return <div onClickCapture={guard} onKeyDownCapture={guard} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    {menu.kind === "context" ? <ChannelMenu {...props} /> :
      <AnchoredLayer target={menu.anchor} position="right" align="start" autoInvert={false} clampHeight className="menuLayer">
        {() => menu.kind === "bookmark" ? <BookmarkMenu {...props} /> : <ChannelMenu {...props} />}
      </AnchoredLayer>}
  </div>;
}
