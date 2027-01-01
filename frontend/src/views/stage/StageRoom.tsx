import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { cx, OverflowCount, Avatar, ConfirmModal, ContextMenu, Heading, openContextMenu, Popout, Scroller, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { menuItems, useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import {
    BoostGemIcon, ChevronSmallDownIcon, CircleXIcon, GroupIcon, HandRequestSpeakIcon, HandRequestSpeakListIcon, MicrophoneIcon, StageModeratorIcon,
    StageIcon, type IconProps
} from "@/icons";
import { usePhone } from "@/platform/phone";
import { computePermissions, useCan, useCurrentUser, useMember, useRelationshipStore, useUser, useVoiceStatesForChannel } from "@/stores";
import { endStage, useVisibleStage } from "@/stores/actions/stage";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import { cameraHidden, useParticipantVideo } from "@/stores/participantVideo";
import { idleStage, stageRole, useStage, type StageInstance } from "@/stores/stage";
import { defaultAvatarURL, displayAvatarURL, displayName, hasPermission, Permissions, STAGE_MODERATOR } from "@/utils";
import { useCallIdle } from "@/views/audio/callIdle";
import { CallHeaderContext, HeaderTool, type CallHeaderSlots } from "@/views/audio/CallHeaderSlots";
import { CallTile } from "@/views/audio/CallRoster";
import { useCallURL } from "@/views/audio/calls";
import { DisconnectControl } from "@/views/audio/DisconnectControl";
import { CallWindowContext, useCallWindow, WindowNotice, WindowToggle, WindowTools } from "@/views/audio/detached/Controls";
import { detached } from "@/views/audio/detached/target";
import { useDetached } from "@/views/audio/detached/windows";
import { joinStage, useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { leaveVoice, useLiveVoice, type LiveCall } from "@/views/audio/liveVoice";
import { participantMenuProps } from "@/views/audio/ParticipantMenu";
import type { PictureFocus } from "@/views/audio/pictureSource";
import { RoomLobby, useRoomNames } from "@/views/audio/RoomLobby";
import { useScreenShare } from "@/views/audio/shareScreen";
import { isStreamOwner, StreamTile } from "@/views/audio/StreamTile";
import { TrayVolume } from "@/views/audio/TrayVolume";
import { VideoMenu } from "@/views/audio/VideoMenu";
import { voiceStatus } from "@/views/audio/VoicePanel";
import { ChannelEventNotice } from "@/views/events/ChannelEventNotice";
import { openModal } from "@/views/menus/shared";
import { openUserProfileModal } from "@/views/profile";
import { UserPopout } from "@/views/profile/UserPopout";
import "@/views/audio/callRoster.css";
import "@/views/audio/joinedCall.css";
import { StageControls } from "./StageControls";
import { stageFailure } from "./stageFailure";
import { useStageWelcome, VideoStageLimit } from "./StageNotices";
import { StageRequests, useStageRequests } from "./StageRequests";
import { openStageTopic, StageStart, StartStageOption } from "./StageStart";
import { speakingSummary } from "./stageText";
import "./stageRoom.css";

function Section({ label, count, icon: Icon, collapsed, toggle, summary, children }: {
  label: string; count: number; icon: ComponentType<IconProps>; collapsed: boolean; toggle(): void; summary?: ReactNode; children: ReactNode;
}) {
  if (!count) return null;
  return <>
    <h3><button type="button" className="stageSection wc-focus-ring" aria-expanded={!collapsed} onClick={toggle}>
      {/* myoo-ignore: emdash-in-code (Discord's text) */}
      <Icon size="custom" width={20} height={20} color="currentColor" /><span className="body-md/semibold">{label} — {count}</span>
      {collapsed && summary}
      <ChevronSmallDownIcon size="custom" width={20} height={20} color="currentColor" className="stageSectionChevron" />
    </button></h3>
    {!collapsed && children}
  </>;
}

interface PeopleProps {
  channel: Channel;
  roster: ReturnType<typeof useStageRoster>;
  focused?: VoiceState;
  stream: boolean;
  large: boolean;
  select(state: VoiceState, stream: boolean): void;
  ref: Ref<HTMLDivElement>;
}

function SpeakerTile({ channel, state, focused, select }: { channel: Channel; state: VoiceState; focused: boolean; select(): void }) {
  const host = useAccess(() => hasPermission(computePermissions(channel, state.user_id), STAGE_MODERATOR));
  const video = state.self_video && !cameraHidden(state.user_id);
  return <div className="stageTile">
    <CallTile channel={channel} state={state} compact={false} focused={focused}
      select={video ? select : () => openUserProfileModal(state.user_id, channel.guild_id ?? undefined)} />
    {host && <Tooltip text={t("GMZqSi")}><span className="stageHost" role="img" aria-label={t("GMZqSi")}><StageModeratorIcon size="xs" color="var(--white)" /></span></Tooltip>}
  </div>;
}

function StagePeople({ channel, roster: { speakers, audience, streams, speaking }, focused, stream, large, select, ref }: PeopleProps) {
  const [hideSpeakers, setHideSpeakers] = useState(false);
  const [hideAudience, setHideAudience] = useState(false);
  const summary = <span className="stageSpeakerSummary">
    {speakers.slice(0, 10).map((state) => <SpeakerFace key={state.user_id} channel={channel} state={state} />)}
    {speakers.length > 10 && <span><OverflowCount count={speakers.length - 10} /></span>}
    {streams.length > 0 && <span className="stageLive">{t("dI3q4h")}</span>}
  </span>;
  const streamTile = (state: VoiceState, selected: boolean) => <StreamTile key={`${state.user_id}:${state.session_id}`} channel={channel} state={state}
    focused={selected} select={() => select(state, true)} />;
  const speakerTile = (state: VoiceState, selected: boolean) => <SpeakerTile key={state.user_id} channel={channel} state={state}
    focused={selected} select={() => select(state, false)} />;
  return <Scroller ref={ref} className="stagePeople">
    {focused && <div className="stageFocused" data-large={large}>{stream ? streamTile(focused, true) : speakerTile(focused, true)}</div>}
    <Section label={t("CduOkx")} count={speaking} icon={MicrophoneIcon} collapsed={hideSpeakers} toggle={() => setHideSpeakers(!hideSpeakers)} summary={summary}>
      <div className="stageSpeakers">
        {streams.map((state) => !(stream && state === focused) && streamTile(state, false))}
        {speakers.map((state) => (stream || state !== focused) && speakerTile(state, false))}
      </div>
    </Section>
    {!speaking && <Heading className="stageEmpty" variant="heading-lg/medium">{t("P63Z/o")}</Heading>}
    <Section label={t("3foUu5")} count={audience.length} icon={GroupIcon} collapsed={hideAudience} toggle={() => setHideAudience(!hideAudience)}>
      <div className="stageAudience">{audience.map((state) => <Listener key={state.user_id} channel={channel} state={state} />)}</div>
    </Section>
  </Scroller>;
}

function Listener({ channel, state }: { channel: Channel; state: VoiceState }) {
  const user = useUser(state.user_id) ?? state.member?.user;
  const member = useMember(channel.guild_id, state.user_id) ?? state.member;
  const name = displayName(user, member) || state.user_id;
  const role = stageRole(state);
  const src = user ? displayAvatarURL(user, member, channel.guild_id, false, 112) : defaultAvatarURL(state.user_id);
  return <Popout position="right" renderPopout={({ closePopout }) =>
    <UserPopout userId={state.user_id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
    <button type="button" className="stageListener wc-focus-ring" {...participantMenuProps(channel, state)} aria-haspopup="dialog" aria-label={t("iC/x/Q", { username: name })}>
      <span className="stageListenerFace">
        <Avatar src={src} size={56} aria-hidden />
        {(role === "requested" || role === "invited") && <span className="stageHand" data-invited={role === "invited"}><HandRequestSpeakIcon size="custom" width={12} height={12} /></span>}
      </span>
      <span className="stageListenerName body-sm/normal" title={name}>{name}{member?.premium_since && <BoostGemIcon size="custom" width={10} height={16} color="var(--guild-boosting-pink)" aria-hidden />}</span>
    </button>
  </Popout>;
}

function SpeakerFace({ channel, state }: { channel: Channel; state: VoiceState }) {
  const user = useUser(state.user_id) ?? state.member?.user;
  const member = useMember(channel.guild_id, state.user_id) ?? state.member;
  const name = displayName(user, member) || state.user_id;
  return <Tooltip text={name} position="bottom"><span>
    <Avatar size={24} aria-label={name} src={user ? displayAvatarURL(user, member, channel.guild_id, false, 48) : defaultAvatarURL(state.user_id)} />
  </span></Tooltip>;
}

function StageHeader({ channel, stage, speaking, listening, children }: {
  channel: Channel; stage?: StageInstance; speaking: number; listening: number; children?: ReactNode;
}) {
  const me = useCurrentUser();
  return <header className="stageHeader" onContextMenu={(event) => {
    const { target } = event;
    if (!stage || !me || !(target instanceof Element) || !event.currentTarget.contains(target) || target.closest("button")) return;
    if (!useContributions.getState().menus.some((menu) => menu.target === "stage")) return;
    openContextMenu(event, (close) =>
      <StageMenu channelId={channel.id} id={stage.id} accountId={me.id} close={close} />);
  }}>
    <StageIcon size="md" role="img" aria-label={t("EErMzA")} color={stage ? "var(--text-muted)" : "currentColor"} />
    <h2 className="heading-md/medium">{stage?.topic ?? channel.name}</h2>
    <span className="stageDivider" aria-hidden />
    <span className="stageCounts">
      <MicrophoneIcon size="xs" aria-hidden /><span>{t("chmM9N", { count: speaking })}</span>
      <GroupIcon size="xs" aria-hidden /><span>{t("+v2pN2", { count: listening })}</span>
    </span>
    {children}
  </header>;
}

function useStageRoster(channel: Channel, states: VoiceState[], self: VoiceState | undefined) {
  const windows = useDetached();
  const sharing = useScreenShare(s => s.channelId === channel.id && !!s.share);
  useParticipantVideo((s) => s.v);
  useRelationshipStore((s) => s.v);
  const speakers: VoiceState[] = [], audience: VoiceState[] = [], streams: VoiceState[] = [];
  let speaking = 0;
  for (const state of states) {
    if (stageRole(state) !== "speaker") audience.push(state);
    else {
      speaking++;
      if (!detached(windows, channel.id, state)) speakers.push(state);
      if (self && (state === self ? sharing && state.self_stream : isStreamOwner(state)) && !detached(windows, channel.id, state, true)) streams.push(state);
    }
  }
  return { speakers, audience, streams, speaking };
}

function RequestsToggle({ channelId, open, toggle }: { channelId: string; open: boolean; toggle(): void }) {
  const waiting = useStageRequests(channelId).filter((state) => stageRole(state) === "requested").length;
  const label = open ? t("gKGz7A") : t("ImQ4dW");
  return <Tooltip text={label} position="bottom">
    <button type="button" className="stageRequestsToggle wc-focus-ring" aria-label={label} aria-expanded={open} onClick={toggle}>
      <HandRequestSpeakListIcon size="md" />
      {waiting > 0 && <span className="stageRequestBadge">{waiting > 99 ? "99+" : waiting}</span>}
    </button>
  </Tooltip>;
}

export function StageRoom({ channel, header }: { channel: Channel; header?: CallHeaderSlots }) {
  const live = useStage(channel.id);
  const idle = useMemo(() => idleStage(channel), [channel]);
  const stage = live ?? idle;
  const child = useContext(CallWindowContext);
  const popped = useCallWindow(channel.id);
  const placeholder = child ? undefined : popped;
  const moderator = useCan(STAGE_MODERATOR, channel);
  const mayMute = useCan(Permissions.MUTE_MEMBERS, channel);
  const { active, busy, button } = useGuildVoiceJoin(channel, stage?.id);
  const states = useVoiceStatesForChannel(channel.id);
  const me = useCurrentUser();
  const sessionId = useVoiceSessionId();
  const connected = !!stage && active?.stageId === stage.id && active.phase === "connected";
  const self = connected && sessionId ? states.find((state) => state.user_id === me?.id && state.session_id === sessionId) : undefined;
  const roster = useStageRoster(channel, states, self);
  const speakerNames = useRoomNames(channel, states.filter((state) => stageRole(state) === "speaker"));
  const people = useRef<HTMLDivElement>(null);
  const [requests, showRequests] = useState(false);
  const [selected, select] = useState<PictureFocus | undefined>(() => self ? useLiveVoice.getState().focus : undefined);
  const [large, enlarge] = useState(false);
  const focused = selected && (selected.stream ? roster.streams : roster.speakers.filter((v) => v.self_video && !cameraHidden(v.user_id)))
    .find((v) => v.user_id === selected.user_id && v.session_id === selected.session_id);
  if (selected && !focused) select(undefined);
  function choose(state: VoiceState, stream: boolean) {
    const same = focused === state && selected?.stream === stream;
    if (same && !large) return enlarge(true);
    enlarge(false);
    select(same ? undefined : { user_id: state.user_id, session_id: state.session_id, stream });
  }
  useStageWelcome();
  useLayoutEffect(() => {
    if (selected) people.current?.scrollTo({ top: 0 });
    if (connected && !placeholder) useLiveVoice.setState({ focus: selected });
  }, [connected, selected, placeholder]);
  const phone = usePhone();
  const main = useRef<HTMLDivElement>(null);
  const idling = useCallIdle(main, !!active && !phone && !placeholder);
  if (!stage) return null;
  const starting = moderator && !live && !active?.backstage;
  const requestsToggle = active && mayMute && !requests && <RequestsToggle channelId={channel.id} open={false} toggle={() => showRequests(true)} />;
  const title = <StageHeader channel={channel} stage={live} speaking={roster.speaking} listening={roster.audience.length}>{!header && requestsToggle}</StageHeader>;
  return <section className="stageRoom" aria-label={t("pNWst0")}>
    <div ref={main} className={cx("stageMain", active && "theme-dark images-dark")} data-active={!!active} data-idle={idling}>
      <CallHeaderContext value={header}>
        {header && requestsToggle && <HeaderTool place="requests">{requestsToggle}</HeaderTool>}
        {header?.title ? createPortal(title, header.title) : !header && title}
      </CallHeaderContext>
      {active && <VideoStageLimit channel={channel} />}
      {placeholder ? <WindowNotice entry={placeholder} /> : starting ?
        <StageStart channel={channel} onContinue={() => joinStage(channel, stage.id, { backstage: true })} /> : active ?
          <StagePeople ref={people} channel={channel} roster={roster} focused={focused} stream={!!selected?.stream} large={large} select={choose} /> :
          <RoomLobby stage channel={channel} states={states.filter((state) => stageRole(state) === "speaker")} summary={speakingSummary(speakerNames)}
            button={button} notice={busy ? t("91WuJ9") : undefined} />}
      {active && <StageFooter channel={channel} call={active} live={live} stage={stage} self={self} moderator={moderator} starting={starting} focused={focused} stream={!!selected?.stream} />}
    </div>
    {requests && active && mayMute && <StageRequests channel={channel} stage={stage} close={() => showRequests(false)} />}
  </section>;
}

function StageFooter({ channel, call, live, stage, self, moderator, starting, focused, stream }: {
  channel: Channel; call: LiveCall; live?: StageInstance; stage: StageInstance; self?: VoiceState; moderator: boolean; starting: boolean; focused?: VoiceState; stream: boolean;
}) {
  const child = useContext(CallWindowContext);
  const url = useCallURL(channel);
  const status = call.phase === "connected" ? !call.canHear ? t("btxSdB") : undefined : voiceStatus(call);
  return <footer className="stageFooter">
    {status && <span className="stageStatus body-sm/medium" role="status">{status}</span>}
    {!live && !starting && !focused && <div className="stagePrompts">
      <ChannelEventNotice channel={channel} />
      {moderator && <StartStageOption channel={channel} highlight />}
    </div>}
    <div className="callTray stageTray" role="group" aria-label={t("pkYeA6")}>
      <div className="trayStart" />
      <div className="trayCenter">
        <StageControls key={stage.id} channel={channel} stage={stage} state={starting ? undefined : self} call={call} moderator={moderator}>
          {!starting && <VideoMenu channel={channel} url={url} editStage={moderator && live ? () => openStageTopic(channel, live) : undefined} />}
        </StageControls>
        <DisconnectControl call={call} menu={moderator && live ? { label: t("K6/mk3"), items: [{ type: "item", id: "end-stage", label: t("Fmx5y/"),
          icon: CircleXIcon, color: "danger", action: () => openEndStage(live) }] } : undefined} />
      </div>
      <div className="trayEnd">
        {focused && <TrayVolume key={`${focused.user_id}:${stream}`} focus={focused} stream={stream} />}
        {child ? <WindowTools /> : <WindowToggle channelId={channel.id} />}
      </div>
    </div>
  </footer>;
}

function openEndStage(stage: StageInstance) {
  openModal((close) => <ConfirmModal title={t("xrYNBI")} variant="danger" confirmText={t("saZaRb")} onClose={close} onConfirm={() => endStage(stage).then(() => {
    if (useLiveVoice.getState().call?.stageId === stage.id) leaveVoice();
  }, stageFailure)}>{t("TP1D8l")}</ConfirmModal>);
}

function StageMenu({ channelId, id, accountId, close }: {
  channelId: string; id: string; accountId: string; close: () => void;
}) {
  const stage = useVisibleStage(channelId, id, accountId);
  const menus = useContributions((s) => s.menus);
  const items = stage && menuItems(menus, "stage", { stage });
  const empty = !items?.length;
  useEffect(() => { if (empty) close(); }, [empty, close]);
  if (!stage || empty) return null;
  return <ContextMenu items={items} aria-label={stage.topic} onClose={close} />;
}
