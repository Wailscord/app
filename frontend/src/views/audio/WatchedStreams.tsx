import { ContextMenu, Popout, type MenuEntry } from "@/components/common";
import type { Channel } from "@/discord/types";
import { S, t } from "@/i18n";
import { ChevronSmallDownIcon, ScreenArrowIcon, ScreenXIcon } from "@/icons";
import { getFriendNickname, getMember, getUser } from "@/stores";
import { displayName } from "@/utils";
import { useLiveVoice } from "./liveVoice";
import { screenShareHidden, selectScreen, stopSharing } from "./shareScreen";
import { useShareItems } from "./VideoMenu";
import { stopWatching, useWatching } from "./watchStream";

type WatchedStream = ReturnType<typeof useWatching.getState>["streams"][number];

function streamerName(channel: Channel, userId: string) {
  const name = displayName(getUser(userId), getMember(channel.guild_id, userId), null);
  return (!channel.guild_id && getFriendNickname(userId)) || name || t(S.UNKNOWN_USER);
}

function watchedItems(channel: Channel, streams: readonly WatchedStream[]): MenuEntry[] {
  return streams.filter((stream) => stream.channelId === channel.id).map((stream) => ({
    type: "item", id: stream.ownerId, icon: ScreenXIcon, action: () => stopWatching(stream.watch),
    label: t("7rkg+/", { username: streamerName(channel, stream.ownerId) }),
  }));
}

export function StreamsMenu({ channel, account, close }: { channel: Channel; account: string; close(): void }) {
  const items = watchedItems(channel, useWatching((s) => s.streams));
  const own = useShareItems(account, channel.id, close, "minimal");
  const sharing = own.length > 0;
  items.push(...own);
  if (sharing) items.push({ type: "separator" }, { type: "item", id: "stop-streaming", label: t("S5anIc"), icon: ScreenXIcon, color: "danger", action: stopSharing });
  else if (!screenShareHidden()) items.push({ type: "item", id: "share-your-screen", label: t("fjBNo1"), icon: ScreenArrowIcon, action: () => selectScreen(channel.id) });
  return <ContextMenu aria-label={t(sharing ? "S5anIc" : "fjBNo1")} onClose={close} items={items} />;
}

export function WatchedStreams({ channel }: { channel: Channel }) {
  const streams = useWatching((s) => s.streams);
  const focus = useLiveVoice((s) => s.focus);
  const watched = streams.filter((stream) => stream.channelId === channel.id);
  if (!watched.length || watched.length === 1 && focus?.stream && focus.user_id === watched[0].ownerId) return null;
  return <Popout position="top" spacing={16} animation="fade" renderPopout={({ closePopout }) =>
    <ContextMenu inline aria-label={t("fjBNo1")} onClose={closePopout} items={watchedItems(channel, watched)} />}>
    <button type="button" className="wc-focus-ring callSplitMenu" aria-label={t("tmiYpF")} aria-haspopup="menu"><ChevronSmallDownIcon size="xs" /></button>
  </Popout>;
}
