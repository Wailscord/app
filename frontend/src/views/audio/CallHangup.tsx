import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { CircleXIcon, ScreenXIcon } from "@/icons";
import { useCurrentUser } from "@/stores";
import { useChannelVoiceActions } from "@/views/menus/channelVoiceActions";
import type { useCallRoster } from "./CallRoster";
import { DisconnectControl, hangupMenu } from "./DisconnectControl";
import type { LiveCall } from "./liveVoice";
import { TrayButton } from "./TrayButton";
import { watchedItems } from "./WatchedStreams";
import { stopWatching, useWatching } from "./watchStream";

export function CallHangup({ call, channel, roster }: { call: LiveCall; channel: Channel; roster: ReturnType<typeof useCallRoster> }) {
  const me = useCurrentUser()?.id;
  const streams = useWatching((s) => s.streams);
  const [endEvent] = useChannelVoiceActions(channel).end.flatMap((item) => item.type === "item" && item.id === "end-event"
    ? [{ ...item, icon: CircleXIcon, color: "danger" as const }] : []);
  const { focus, stream, focusTile } = roster;
  const items = watchedItems(channel, streams);
  const watched = stream && focus && focus.user_id !== me ? streams.find((entry) => entry.channelId === channel.id && entry.ownerId === focus.user_id) : undefined;
  if (focus && watched) return <TrayButton icon={ScreenXIcon} color="disconnect" label={t("q3O3J8")} onClick={() => {
    stopWatching(watched.watch);
    focusTile(focus, true, false);
  }} menu={items.length > 1 ? hangupMenu({ label: t("PdRCRg"), items }) : undefined} />;
  return <DisconnectControl call={call} menu={endEvent ? { label: t("K6/mk3"), items: [endEvent] } :
    items.length ? { label: t("PdRCRg"), items } : undefined} />;
}
