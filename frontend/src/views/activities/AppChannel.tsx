import { useEffect, useState } from "react";
import { cx } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, navigate, useRoute } from "@/router";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { ChannelHeader } from "@/views/channelHeader";
import { MessageList } from "@/views/chat";
import { Composer } from "@/views/composer";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { SearchResultsPanel } from "@/views/search";
import { useChatSidePanel } from "@/views/uiState";
import { usePanelBack } from "@/views/usePanelBack";
import { RoomApplicationPrompt, useRoomApplication } from "./RoomApplication";

export function AppChannel({ channel }: { channel: Channel }) {
  const room = useRoomApplication(channel);
  const { app } = room;
  const elsewhere = useMainActivityStore((s) => s.popOut && s.launch?.destination?.channelId === channel.id);
  const route = useRoute();
  const linked = route.name === "channel" && route.channelId === channel.id && route.messageId != null;
  const [open, setOpen] = useState(linked);
  const [full, setFull] = useState(false);
  const panel = useChatSidePanel(channel);
  usePanelBack(channel.id, panel?.kind === "search");
  useEffect(() => { if (linked) setOpen(true); }, [linked]);
  function toggle() {
    if (linked && open) navigate(channelPath(channel.guild_id ?? null, channel.id), { replace: true });
    setOpen(!open);
    setFull(false);
  }
  function showChat(whole: boolean) { setFull(whole); setOpen(true); }
  return <section className="chatPage container appChannel" aria-label={channel.name ?? undefined}>
    <ChannelHeader channel={channel} icon={app && <AppIcon app={app} size={20} />} voiceChat={{ open, toggle, full: open && full, showChat }} />
    <div className="voice-room-body">
      <div className={cx("voice-room-main", open && full && "appChannelChat")}>
        <RoomApplicationPrompt {...elsewhere ? { app: undefined, title: t("2KIDX+") } : room} />
        {open && <section className="voice-chat" aria-label={t("/VQax8")}>
          <MessageList channelId={channel.id} guildId={channel.guild_id ?? null} />
          <Composer channel={channel} />
        </section>}
      </div>
      {panel?.kind === "search" && <SearchResultsPanel channelId={channel.id} search={panel} />}
    </div>
  </section>;
}
