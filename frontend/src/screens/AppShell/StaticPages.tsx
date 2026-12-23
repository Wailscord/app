import { Activity } from "react";
import { Anchor, Button, EmptyState } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { LinkExternalSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { useRoute } from "@/router";
import { useCurrentUser, useVoiceStatesForChannel } from "@/stores";
import { DiscoveryPage } from "./DiscoveryPage";
import { MessageRequests } from "./MessageRequests";
import { NitroHome } from "./NitroHome";
import { Shop } from "./Shop";
import { useCallURL } from "@/views/audio/calls";
import { CallChat } from "@/views/audio/CallChatPreviews";
import { useCallControl } from "@/views/audio/callShortcuts";
import { useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { JoinedCall, useJoinedCall } from "@/views/audio/JoinedCall";
import { RoomPreview } from "@/views/audio/living/LivingRoom";
import { useRoomTreatment } from "@/views/audio/living/layout";
import { RoomLobby, useRoomNames } from "@/views/audio/RoomLobby";
import { ChannelHeader } from "@/views/channelHeader";
import { MessageList } from "@/views/chat";
import { Composer } from "@/views/composer";
import { SearchResultsPanel } from "@/views/search";
import { StageRoom } from "@/views/stage/StageRoom";
import { voiceSummary } from "@/views/stage/stageText";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { usePanelBack } from "@/views/usePanelBack";
import "./voiceRoom.css";

export function VoiceChannelPage({ channel }: { channel: Channel }) {
  return <VoiceRoom key={channel.id} channel={channel} />;
}

function VoiceRoom({ channel }: { channel: Channel }) {
  const route = useRoute();
  const linked = route.name === "channel" && route.channelId === channel.id && route.messageId != null;
  const joined = useJoinedCall(channel);
  const room = !!useRoomTreatment(channel);
  const chatVisible = useUIState((s) => s.voiceChats[channel.id]);
  const open = linked || !!chatVisible;
  const panel = useChatSidePanel(channel);
  usePanelBack(channel.id, panel?.kind === "search");
  const toggle = () => useUIState.getState().toggleVoiceChat(channel.id);
  useCallControl("openVoiceChat", () => {
    if (joined?.expanded) joined.expand(false);
    if (!open) toggle();
  });
  useCallControl("toggleVoiceChat", () => {
    if (!joined) return false;
    if (joined.expanded) joined.expand(false);
    if (!joined.expanded || !open) toggle();
  });
  return (
    <div className="shell-voice">
      {!joined?.expanded && <ChannelHeader channel={channel} voiceChat={{ open, toggle, room }} />}
      <div className="voice-room-body">
        <div className="voice-room-main">
          {joined ? <JoinedCall {...joined} chat={{ open, toggle }} />
            : channel.type === ChannelType.GUILD_STAGE_VOICE ? <StageRoom channel={channel} />
            : room ? <RoomPreview channel={channel}><VoicePreview channel={channel} open={open} toggle={toggle} /></RoomPreview>
            : <VoicePreview channel={channel} open={open} toggle={toggle} />}
          {(!open || joined?.expanded) && <CallChat channel={channel} />}
          {open && <Activity mode={joined?.expanded ? "hidden" : "visible"}>
            <section className="voice-chat" aria-label={t("/VQax8")}>
              <MessageList channelId={channel.id} guildId={channel.guild_id ?? null} />
              <Composer channel={channel} />
            </section>
          </Activity>}
        </div>
        {!joined?.expanded && panel?.kind === "search" && <SearchResultsPanel channelId={channel.id} search={panel} />}
      </div>
    </div>
  );
}

function VoicePreview({ channel, open, toggle }: { channel: Channel; open: boolean; toggle: () => void }) {
  const states = useVoiceStatesForChannel(channel.id);
  const names = useRoomNames(channel, states);
  const url = useCallURL(channel);
  const me = useCurrentUser();
  const { busy, button } = useGuildVoiceJoin(channel);
  const elsewhere = states.some((state) => state.user_id === me?.id);
  return <RoomLobby channel={channel} states={states} summary={voiceSummary(names)} button={url && !elsewhere ? button : null}
    notice={url && !elsewhere && busy ? t("91WuJ9") : undefined}>
    {!open && <Button variant="overlay-primary" onClick={toggle}>{t("5KxXrK")}</Button>}
    {url && <Anchor href={url} className="voice-room-handoff">{t("q5jLJB")}<LinkExternalSmallIcon size="xs" /></Anchor>}
  </RoomLobby>;
}

export function StaticPage({ name, search, collectionId, itemSkuId }: { name: string; search?: string; collectionId?: string; itemSkuId?: string }) {
  if (name === "guild-discovery") return <DiscoveryPage />;
  if (name === "message-requests") return <MessageRequests />;
  if (name === "shop") return <Shop search={search} collectionId={collectionId} itemSkuId={itemSkuId} />;
  if (name === "store") return <NitroHome search={search} />;
  return <div className="shell-staticPage"><EmptyState title={t("ai6Lbr")}>{t("LTr+x9")}</EmptyState></div>;
}
