import { useContext, useLayoutEffect, useState, type ComponentType, type ReactNode } from "react";
import { Anchor, Text, Tooltip, cx, useEscapeLayer } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import {
    AppsIcon, ChatIcon, CircleXIcon, DoorExitIcon, GridSquareIcon, LinkExternalSmallIcon, MaximizeIcon, MinimizeIcon, SettingsIcon, UserPlusIcon, type IconProps
} from "@/icons";
import { useRoute, type Route } from "@/router";
import { useCan, useCurrentUser, useGuild, useVoiceStatesForChannel } from "@/stores";
import { closeMainActivity, useMainActivityStore } from "@/stores/actions/mainActivity";
import { voiceAppEnabled } from "@/stores/channelActivity";
import { useExperimentStore } from "@/stores/experiments";
import { Permissions } from "@/utils";
import { MainActivityHost } from "@/views/activities/MainActivity";
import { RoomApplicationPrompt, useRoomApplication } from "@/views/activities/RoomApplication";
import { AudioButton } from "@/views/guilds/AccountPanel";
import { openInviteModal } from "@/views/menus";
import { useChannelVoiceActions } from "@/views/menus/channelVoiceActions";
import { openSettings } from "@/views/settings/store";
import { CallQuest } from "@/views/quests/QuestPanels";
import { ChannelEventNotice } from "@/views/events/ChannelEventNotice";
import { CameraControl } from "./CallCamera";
import { CallRoster, useCallRoster } from "./CallRoster";
import { useCallURL } from "./calls";
import { CallActivityButton, useCallActivityTile } from "./CallActivities";
import { CallClips } from "./CallClips";
import { streamConnection, useLiveVoice, type LiveCall } from "./liveVoice";
import { ScreenShare } from "./ScreenShare";
import { WatchedStreams } from "./WatchedStreams";
import { useSpeakingProps } from "./speaking";
import { useCallHeight } from "./useCallHeight";
import { LivingRoom } from "./living/LivingRoom";
import { RoomControls } from "./living/RoomControls";
import { useRoomView } from "./living/layout";
import { roomGrid, useLivingRoom } from "./living/room";
import { VideoMenu } from "./VideoMenu";
import { voiceStatus } from "./VoicePanel";
import { VoiceEffectVisuals } from "./VoiceEffectLayer";
import { VoiceSoundboard } from "./VoiceSoundboard";
import { DisconnectControl } from "./DisconnectControl";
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
      <Icon size="refresh_sm" />
    </button>
  </Tooltip>;
}

function CallAudio({ call, channel, children }: { call: LiveCall; channel: Channel; children?: ReactNode }) {
  const me = useCurrentUser();
  const speech = useSpeakingProps(me?.id ?? "", call.channelId);
  const child = useContext(CallWindowContext);
  const [endEvent] = useChannelVoiceActions(channel).end.flatMap((item) => item.type === "item" && item.id === "end-event"
    ? [{ ...item, icon: CircleXIcon, color: "danger" as const }] : []);
  return <div className="callAudioControls">
    <AudioButton tray speaking={!!speech} />
    <AudioButton deafen />
    <CameraControl channelId={call.channelId} />
    <span className="callSplit"><ScreenShare call={call} /><WatchedStreams channel={channel} /></span>
    {children}
    {call.phase === "connected" && <VoiceSoundboard call={call} tray />}
    <Control icon={SettingsIcon} className="callSettings" label={t("fC7aQW")} action={() => { child?.surface.focus(true); openSettings("voice-video"); }} />
    <span className="callSplit"><DisconnectControl call={call}
      end={endEvent && { label: t("K6/mk3"), item: endEvent }} /></span>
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

export function JoinedCall({ channel, call, url, chat, expanded, expand }: JoinedProps) {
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
  const inviteLabel = t(inApp ? "OzOM/q" : roster.focus && roster.stream ? "6VQaqd" : "0jeAXt");
  const restriction = !call.canHear ? t("btxSdB") : !call.canSpeak ? t("etJjgW") : null;
  const status = call.phase === "connected" ? restriction : voiceStatus(call);
  const channelApp = useExperimentStore(() => !!channel.application_id && voiceAppEnabled(channel));
  const connection = streamConnection(channel.id);
  const launcher = child ? { open: false, toggle: () => expand(false) } : chat;
  const tile = useCallActivityTile(channel, states.length, launcher);
  const people = <CallRoster channel={channel} roster={roster} compact={compact} extra={tile} />;
  const room = useLivingRoom(channel.id, true);
  const grid = useRoomView(s => s.grid);
  const layout = room?.data ? { checked: grid, toggle: () => roomGrid(room, !grid) } : { checked: !roster.focus, toggle: roster.toggleGrid };
  return <section ref={ref} className={cx("joinedCall", !chat && "privateCall", compact && "compactCall")}
    data-expanded={expanded} aria-label={t("EZgS+9")} style={{ height }}>
    {status && <span className="callStatus body-sm/medium" role="status">{status}</span>}
    {placeholder ? <WindowNotice entry={placeholder} /> : channelApp && connection && !child ?
      <VoiceChannelApp key={channel.application_id} channel={channel} callId={connection.id}>{people}</VoiceChannelApp> : room ?
        <LivingRoom room={room} channel={channel} states={states} roster={roster}>{people}</LivingRoom> : people}
    {!placeholder && connection && roster.effectSession && <VoiceEffectVisuals key={`${channel.id}:${connection.id}:${roster.effectSession}`}
      channel={channel} targets={roster.targets} />}
    {!placeholder && channel.guild_id && <ChannelEventNotice channel={channel} />}
    {!placeholder && !child && <CallQuest userIds={states.map((state) => state.user_id)} />}
    <div className="callTray scroller-thin" role="group" aria-label={t("pkYeA6")}>
      <div className="callTrayStart">
        {call.clipsEnabled && <CallClips warning={call.clipsWarning} />}
        {invite && <Control icon={UserPlusIcon} label={inviteLabel} action={invite} />}
        {(chat || expanded) && <Control icon={ChatIcon} label={t(!expanded && chat?.open ? "nthdxB" : "5KxXrK")}
          action={() => {
            expand(false);
            if (!expanded || !chat?.open) chat?.toggle();
          }} />}
      </div>
      <CallAudio call={call} channel={channel}>{!channelApp && <CallActivityButton channel={channel} chat={launcher} />}</CallAudio>
      <div className="callTrayEnd">
        {expanded && room?.data && <RoomControls channel={channel} />}
        <VideoMenu channel={channel} invite={invite} inApp={inApp} grid={placeholder ? undefined : layout} />
        <Tooltip text={t("q5jLJB")}>
          <Anchor href={url} className="wc-focus-ring" aria-label={t("q5jLJB")}><LinkExternalSmallIcon size="refresh_sm" /></Anchor>
        </Tooltip>
        {child ? <WindowTools /> : <>
          {!channelApp && <WindowToggle channelId={channel.id} />}
          {!placeholder && <Control icon={expanded ? MinimizeIcon : MaximizeIcon} label={t(expanded ? "CxOC4U" : "IxVmZi")}
            action={() => expand(!expanded)} />}
        </>}
      </div>
    </div>
    {separator && <div className="callResize wc-focus-ring" role="separator" aria-label={t("EZgS+9")} aria-orientation="horizontal" tabIndex={0} {...separator} />}
  </section>;
}
