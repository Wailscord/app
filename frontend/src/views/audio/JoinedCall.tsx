import { useContext, useLayoutEffect, useState, type ComponentType, type ReactNode } from "react";
import { Text, Tooltip, cx, useEscapeLayer } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import {
    AppsIcon, ChatIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, DoorExitIcon, FullscreenEnterIcon, FullscreenExitIcon, GridSquareIcon, GroupPlusIcon, type IconProps
} from "@/icons";
import { useRoute, type Route } from "@/router";
import { usePhone } from "@/platform/phone";
import { useCan, useGuild, useVoiceStatesForChannel } from "@/stores";
import { closeMainActivity, useMainActivityStore } from "@/stores/actions/mainActivity";
import { voiceAppEnabled } from "@/stores/channelActivity";
import { useExperimentStore } from "@/stores/experiments";
import { Permissions } from "@/utils";
import { MainActivityHost } from "@/views/activities/MainActivity";
import { RoomApplicationPrompt, useRoomApplication } from "@/views/activities/RoomApplication";
import { openInviteModal } from "@/views/menus";
import { CallQuest } from "@/views/quests/QuestPanels";
import { ChannelEventNotice } from "@/views/events/ChannelEventNotice";
import { CameraControl } from "./CallCamera";
import { CallRoster, useCallRoster, type CallRosterState } from "./CallRoster";
import { ConsoleTransfer } from "./ConsoleTransfer";
import { useCallURL } from "./calls";
import { CallActivityButton, useCallActivityTile } from "./CallActivities";
import { CallClips } from "./CallClips";
import { CallHangup } from "./CallHangup";
import { CallHeader } from "./CallHeader";
import { CallHeaderContext, type CallHeaderSlots } from "./CallHeaderSlots";
import { useCallIdle } from "./callIdle";
import { streamConnection, useLiveVoice, type LiveCall } from "./liveVoice";
import { ScreenShare } from "./ScreenShare";
import { useCallHeight } from "./useCallHeight";
import { LivingRoom } from "./living/LivingRoom";
import { RoomControls } from "./living/RoomControls";
import { useRoomView } from "./living/layout";
import { roomGrid, useLivingRoom } from "./living/room";
import { VideoMenu } from "./VideoMenu";
import { voiceStatus } from "./VoicePanel";
import { VoiceEffectVisuals } from "./VoiceEffectLayer";
import { VoiceSoundboard } from "./VoiceSoundboard";
import { TrayAudio } from "./TrayAudio";
import { TrayVolume } from "./TrayVolume";
import { CallWindowContext, useCallWindow, WindowNotice, WindowToggle, WindowTools } from "./detached/Controls";
import "./joinedCall.css";

interface ControlProps {
  icon: ComponentType<IconProps>;
  label: string;
  className?: string;
  action(): void;
}

function Control({ icon: Icon, label, className, action }: ControlProps) {
  return <Tooltip text={label}>
    <button type="button" className={cx("wc-focus-ring", className)} aria-label={label} onClick={action}>
      <Icon size="md" />
    </button>
  </Tooltip>;
}

function CallControls({ call, channel, roster, children, more }: {
  call: LiveCall; channel: Channel; roster: CallRosterState; children?: ReactNode; more: ReactNode;
}) {
  return <div className="trayCenter">
    <div className="traySection">
      <TrayAudio call={call} />
      <CameraControl tray channelId={call.channelId} />
    </div>
    <div className="traySection traySecondary">
      <ScreenShare call={call} />
      {children}
      {call.phase === "connected" && <VoiceSoundboard call={call} tray />}
      {more}
    </div>
    <CallHangup call={call} channel={channel} roster={roster} />
  </div>;
}

function VoiceChannelApp({ channel, callId, children }: { channel: Channel; callId: string; children: ReactNode }) {
  const [grid, setGrid] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const room = useRoomApplication(channel, callId);
  const launch = useMainActivityStore((s) => s.launch?.destination?.voiceCallId === callId ? s.launch : null);
  const appId = channel.application_id;
  useLayoutEffect(() => () => {
    const active = useMainActivityStore.getState().launch;
    if (active?.destination?.voiceCallId === callId && active.applicationId === appId) closeMainActivity(active);
  }, [callId, appId]);
  useLayoutEffect(() => {
    if (launch && room.app?.id !== launch.applicationId) closeMainActivity(launch);
  }, [launch, room.app]);
  return <>
    <div className="callAppToolbar" ref={setToolbar} role="group" aria-label={t("AdT7SZ")}>
      <Text variant="body-sm/semibold" lineClamp={1} color="none">{room.app?.name ?? t("AdT7SZ")}</Text>
      <Control icon={grid ? AppsIcon : GridSquareIcon} label={t(grid ? "ZtYyOx" : "3jrUBj")} action={() => setGrid(!grid)} />
      {launch && <Control icon={DoorExitIcon} label={t("D+wwh8")} action={() => { setGrid(true); closeMainActivity(launch); }} />}
    </div>
    {grid && children}
    <div className="callAppPane" hidden={grid}>
      {launch ? <MainActivityHost voice={{ callId, grid, toolbar }} /> : <RoomApplicationPrompt {...room} />}
    </div>
  </>;
}

interface JoinedProps {
  channel: Channel;
  call: LiveCall;
  url: string;
  expanded: boolean;
  expand(value: boolean): void;
  chat?: { open: boolean; toggle(): void };
  header?: CallHeaderSlots;
}

export function useJoinedCall(channel: Channel | undefined) {
  const call = useLiveVoice((s) => s.call && !s.call.stageId && s.call.channelId === channel?.id ? s.call : null);
  const url = useCallURL(call ? channel : undefined);
  const route = useRoute();
  const [fullView, setFullView] = useState<Route>();
  const expanded = fullView === route && !!url;
  if (fullView && !expanded) setFullView(undefined);
  useEscapeLayer(() => setFullView(undefined), expanded);
  if (!call || !channel || !url) return;
  return { channel, call, url, expanded, expand: (value: boolean) => setFullView(value ? route : undefined) };
}

export function JoinedCall({ channel, call, url, chat, header, expanded, expand }: JoinedProps) {
  const states = useVoiceStatesForChannel(channel.id);
  const popped = useCallWindow(channel.id);
  const child = useContext(CallWindowContext);
  const placeholder = child ? undefined : popped;
  const roster = useCallRoster(channel, states, !!placeholder);
  const guild = useGuild(channel.guild_id);
  const canInvite = useCan(Permissions.CREATE_INSTANT_INVITE, channel);
  const invite = (chat || child) && guild && canInvite ? () => { child?.surface.focus(true); openInviteModal(guild, channel); } : undefined;
  const compact = !expanded && !chat && !states.some((v) => v.self_video || v.self_stream);
  const { ref, height, separator } = useCallHeight(!chat && !expanded, compact);
  const inApp = useMainActivityStore((s) => s.room?.channelId === channel.id);
  const inviteLabel = t(inApp ? "OzOM/q" : roster.focus && roster.stream ? "6VQaqd" : "6F9ivu");
  const phone = usePhone();
  const idle = useCallIdle(ref, !compact && !phone && !placeholder);
  const showChat = expanded || !chat;
  const restriction = !call.canHear ? t("btxSdB") : !call.canSpeak ? t("etJjgW") : null;
  const status = call.phase === "connected" ? restriction : voiceStatus(call);
  const channelApp = useExperimentStore(() => !!channel.application_id && voiceAppEnabled(channel));
  const connection = streamConnection(channel.id);
  const launcher = child ? { open: false, toggle: () => expand(false) } : chat;
  const tile = useCallActivityTile(channel, states.length, launcher);
  const people = <ConsoleTransfer channelId={channel.id}><CallRoster channel={channel} roster={roster} compact={compact} extra={tile} /></ConsoleTransfer>;
  const room = useLivingRoom(channel.id, true);
  const grid = useRoomView(s => s.grid);
  const layout = room?.data ? { checked: grid, toggle: () => roomGrid(room, !grid) } : { checked: !roster.focus, toggle: roster.toggleGrid };
  return <CallHeaderContext value={header}><section ref={ref} className={cx("joinedCall", !chat && "privateCall", compact ? "compactCall" : "theme-dark theme-midnight images-dark")}
    data-expanded={expanded} data-idle={idle} aria-label={t("EZgS+9")} style={{ height }}>
    {status && <span className="callStatus body-sm/medium" role="status">{status}</span>}
    {placeholder ? <WindowNotice entry={placeholder} /> : channelApp && connection && !child ?
      <VoiceChannelApp key={channel.application_id} channel={channel} callId={connection.id}>{people}</VoiceChannelApp> : room ?
        <LivingRoom room={room} channel={channel} states={states} roster={roster}>{people}</LivingRoom> : people}
    {!placeholder && connection && roster.effectSession && <VoiceEffectVisuals key={`${channel.id}:${connection.id}:${roster.effectSession}`}
      channel={channel} targets={roster.targets} />}
    {header && !placeholder && <CallHeader channel={channel} call={call} roster={roster} />}
    {!placeholder && channel.guild_id && <ChannelEventNotice channel={channel} />}
    {!placeholder && !child && <CallQuest userIds={states.map((state) => state.user_id)} />}
    <div className="callTray scroller-thin" role="group" aria-label={t("pkYeA6")}>
      <div className="trayStart">
        {call.clipsEnabled && (!header || placeholder) && <CallClips warning={call.clipsWarning} />}
        {invite && <Control icon={GroupPlusIcon} className="trayEdge trayInvite" label={inviteLabel} action={invite} />}
        {showChat && !child && <Control icon={chat ? ChatIcon : expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon} className="trayEdge"
          label={t(chat ? "5KxXrK" : expanded ? "kkKapG" : "5MstTl")} action={() => {
            expand(!expanded);
            if (chat && !chat.open) chat.toggle();
          }} />}
        {child && <Control icon={ChatIcon} className="trayEdge" label={t("5KxXrK")} action={() => expand(false)} />}
      </div>
      <CallControls call={call} channel={channel} roster={roster}
        more={<VideoMenu channel={channel} invite={invite} inApp={inApp} url={url} grid={placeholder ? undefined : layout} />}>
        {!channelApp && <CallActivityButton channel={channel} chat={launcher} />}
      </CallControls>
      <div className="trayEnd">
        {expanded && room?.data && <RoomControls channel={channel} />}
        {!placeholder && roster.focus && <TrayVolume key={`${roster.focus.user_id}:${roster.stream}`} focus={roster.focus} stream={roster.stream} />}
        {child ? <WindowTools /> : <>
          {!channelApp && <WindowToggle channelId={channel.id} />}
          {!placeholder && <Control icon={expanded ? FullscreenExitIcon : FullscreenEnterIcon} className="trayEdge" label={t(expanded ? "CxOC4U" : "IxVmZi")}
            action={() => expand(!expanded)} />}
        </>}
      </div>
    </div>
    {separator && <div className="callResize wc-focus-ring" role="separator" aria-label={t("EZgS+9")} aria-orientation="horizontal" tabIndex={0} {...separator} />}
  </section></CallHeaderContext>;
}
