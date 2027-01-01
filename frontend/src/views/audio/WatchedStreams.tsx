import { ContextMenu, type MenuEntry } from "@/components/common";
import type { Channel } from "@/discord/types";
import { S, t } from "@/i18n";
import { PauseIcon, PlayIcon, ScreenArrowIcon, ScreenXIcon } from "@/icons";
import { getFriendNickname, getMember, getUser } from "@/stores";
import { displayName } from "@/utils";
import { screenShareHidden, selectScreen, stopSharing, toggleShareControl, useScreenShare } from "./shareScreen";
import { useShareItems } from "./VideoMenu";
import { stopWatching, useWatching } from "./watchStream";

type WatchedStream = ReturnType<typeof useWatching.getState>["streams"][number];

function streamerName(channel: Channel, userId: string) {
  const name = displayName(getUser(userId), getMember(channel.guild_id, userId), null);
  return (!channel.guild_id && getFriendNickname(userId)) || name || t(S.UNKNOWN_USER);
}

export function watchedItems(channel: Channel, streams: readonly WatchedStream[]): MenuEntry[] {
  return streams.filter((stream) => stream.channelId === channel.id).map((stream) => ({
    type: "item", id: stream.ownerId, icon: ScreenXIcon, action: () => stopWatching(stream.watch),
    label: t("7rkg+/", { username: streamerName(channel, stream.ownerId) }),
  }));
}

export function StreamsMenu({ channel, account, own = false, close }: { channel: Channel; account: string; own?: boolean; close(): void }) {
  const watched = watchedItems(channel, useWatching((s) => s.streams));
  const settings = useShareItems(account, channel.id, close, "minimal");
  const paused = useScreenShare((s) => s.paused);
  const live = useScreenShare((s) => s.phase === "connected");
  const sharing = settings.length > 0;
  const items: MenuEntry[] = [];
  if (sharing) items.push({ type: "item", id: "stop-streaming", label: t("S5anIc"), icon: ScreenXIcon, color: "danger", action: stopSharing });
  else if (!screenShareHidden()) items.push({ type: "item", id: "share-your-screen", label: t("fjBNo1"), icon: ScreenArrowIcon, action: () => selectScreen(channel.id) });
  if (sharing && live) items.push({ type: "item", id: "pause-streaming", label: t(paused ? "YGm6SZ" : "TVAd5J"), icon: paused ? PlayIcon : PauseIcon,
    action: () => toggleShareControl("pause") });
  return <ContextMenu inline aria-label={t(sharing ? "S5anIc" : "fjBNo1")} onClose={close} items={[
    ...(own ? [] : [{ type: "group" as const, items: watched }]), ...items, ...settings,
  ]} />;
}
