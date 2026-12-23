import { useEffect, useMemo, useState } from "react";
import { Heading, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { channelPath, getPath, getRoute, navigate, useRoute, viewPath } from "@/router";
import { notificationPlacement } from "@/router/notifications";
import { inboxChannel } from "@/router/tabLocations";
import { bulkAck } from "@/stores/actions/channels";
import { useLurkingStore } from "@/stores/lurking";
import { ackThrough, getReadState } from "@/stores/readState";
import { savedSession } from "@/stores/savedMessages";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { compareIds } from "@/utils/snowflake";
import { NotificationCenter } from "./NotificationCenter";
import { notificationChannel } from "./notificationAccess";
import { getNotificationFeed, loadNotificationFeed, useNotificationFeed, type NotificationFeed, type NotificationItem } from "./notificationFeed";

type Selection = { channelId: string; messageId: string };

function currentItem(item: NotificationItem, feed: NotificationFeed): NotificationItem | undefined {
  const { id, channel_id } = item.message;
  if (item.kind === "bookmark") {
    const saved = savedSession().records.get(id);
    if (saved?.save_data.due_at != null || saved?.message?.channel_id !== channel_id || saved.message.id !== id) return;
    return { ...item, message: saved.message };
  }
  return feed.items.find((row) => row.message.id === id && row.message.channel_id === channel_id);
}

function* channelMessages(feed: NotificationFeed, id: string) {
  for (const item of feed.items) if (item.message.channel_id === id) yield item.message;
}

export function NotificationPane({ sidebar = false, close }: { sidebar?: boolean; close?: () => void }) {
  const route = useRoute();
  const feed = useNotificationFeed();
  const account = useUserStore((s) => s.currentUserId);
  const auth = useUserStore((s) => s.authSession);
  const generation = useLurkingStore((s) => s.generation);
  const [filter, setFilter] = useState<"all" | "mentions" | "bookmarks">("all");
  const [selection, select] = useState<Selection>();
  const selectedId = route.name === "channel" ? route.messageId ?? undefined : undefined;
  const selected = selection?.messageId === selectedId ? selection : undefined;
  const displayed = useMemo(() => selected ? getNotificationFeed(selected) : feed, [feed, selected]);
  const unreadTails = useMemo(() => new Map(feed.unreadChannelIds.map((id) => [id, getReadState(id).lastMessageId])), [feed]);
  useEffect(() => {
    loadNotificationFeed({ open: true });
  }, []);
  useEffect(() => {
    if (selection && !selected) select(undefined);
    if (sidebar && !selectedId) setFilter("all");
  }, [selection, selected, selectedId, sidebar]);

  function active() {
    const placement = notificationPlacement();
    return !!account && account === getCurrentUserId() && useUserStore.getState().authSession === auth &&
      useLurkingStore.getState().generation === generation && getRoute() === route && !!placement && (placement === "sidebar") === sidebar;
  }
  function activate(item: NotificationItem, jump: boolean) {
    if (!active()) return;
    const current = getNotificationFeed();
    const actual = currentItem(item, current);
    const row = actual ?? (selected && currentItem(item, getNotificationFeed(selected)));
    if (!row) return;
    const message = row.message;
    const channel = notificationChannel(message);
    if (!channel || !inboxChannel(channel.id)) return;
    if (actual?.unread) ackThrough(message, channelMessages(current, channel.id));
    if (!jump) {
      if (selected && channel.id === selected.channelId && compareIds(message.id, selected.messageId) >= 0) select(undefined);
      return;
    }
    if (sidebar) select(item.unread ? { channelId: channel.id, messageId: message.id } : undefined);
    const path = channelPath(sidebar ? "@inbox" : channel.guild_id ?? null, channel.id, message.id);
    close?.();
    if (viewPath(path) === getPath()) document.getElementById(`chat-messages-${channel.id}-${message.id}`)?.scrollIntoView({ block: "center" });
    else navigate(path);
  }
  function markAll() {
    if (!active()) return;
    const ids = getNotificationFeed().unreadChannelIds.filter((id) => unreadTails.has(id) &&
      unreadTails.get(id) === getReadState(id).lastMessageId && inboxChannel(id));
    select(undefined);
    if (ids.length) void bulkAck(ids).catch(() => {
      if (active()) showToast(t("R0RpRX"), { kind: "error" });
    });
  }
  return <NotificationCenter feed={displayed} sidebar={sidebar} filter={filter} onFilter={setFilter} selectedId={selectedId}
    onOpen={(item) => activate(item, true)} onMarkRead={(item) => activate(item, false)} onMarkAllRead={markAll} />;
}

export function EmptyNotifications() {
  return <div className="nci_welcome"><div>
    <Heading level={1} variant="heading-xxl/medium">{t("VAK+h9")}</Heading>
    <Text variant="body-lg/normal" color="text-muted">{t("dcpdhC")}</Text>
  </div></div>;
}
