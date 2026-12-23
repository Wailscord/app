import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type Ref } from "react";
import { OverflowCount, Anchor, Avatar, Button, ConfirmModal, ContextMenu, Heading, openContextMenu, Scroller, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { menuItems, useContributions } from "@/extensions/registry";
import { t } from "@/i18n";
import {
    ChevronSmallDownIcon, CircleXIcon, GroupIcon, HandRequestSpeakIcon, HandRequestSpeakListIcon, LinkExternalSmallIcon, MicrophoneArrowRightIcon, MicrophoneIcon,
    MicrophoneSlashIcon, StageModeratorIcon, StageIcon, StageMinusIcon, XSmallIcon, type IconProps
} from "@/icons";
import { computePermissions, useCan, useCurrentUser, useMember, useRelationshipStore, useUser, useVoiceStatesForChannel } from "@/stores";
import { changeStageVoice, endStage, useVisibleStage } from "@/stores/actions/stage";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import { cameraHidden, useParticipantVideo } from "@/stores/participantVideo";
import { idleStage, stageRole, useStage, type StageInstance } from "@/stores/stage";
import { defaultAvatarURL, displayAvatarURL, displayName, hasPermission, Permissions, STAGE_MODERATOR } from "@/utils";
import { BackgroundWarning, CameraTile } from "@/views/audio/CallCamera";
import { useCallURL } from "@/views/audio/calls";
import { DisconnectControl } from "@/views/audio/DisconnectControl";
import { CallWindowContext, useCallWindow, WindowNotice, WindowToggle, WindowTools } from "@/views/audio/detached/Controls";
import { detached } from "@/views/audio/detached/target";
import { useDetached } from "@/views/audio/detached/windows";
import { joinStage, useGuildVoiceJoin } from "@/views/audio/GuildVoiceJoin";
import { leaveVoice, useLiveVoice, useSessionMuted, type LiveCall } from "@/views/audio/liveVoice";
import { LocalMuteIcon, participantMenuProps } from "@/views/audio/ParticipantMenu";
import { RoomLobby, useRoomNames } from "@/views/audio/RoomLobby";
import { useScreenShare } from "@/views/audio/shareScreen";
import { useSpeakingProps } from "@/views/audio/speaking";
import { isStreamOwner, StreamTile } from "@/views/audio/StreamTile";
import { VideoMenu } from "@/views/audio/VideoMenu";
import { voiceStatus } from "@/views/audio/VoicePanel";
import { ChannelEventNotice } from "@/views/events/ChannelEventNotice";
import { openModal } from "@/views/menus/shared";
import "@/views/audio/callRoster.css";
import "@/views/audio/joinedCall.css";
import { MusicControl, StageControls } from "./StageControls";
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
      <Icon size="custom" width={20} height={20} color="currentColor" /><span>{label} — {count}</span>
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
  select(state: VoiceState | undefined): void;
  participant(state: VoiceState): ReactNode;
  ref: Ref<HTMLDivElement>;
}

function StagePeople({ channel, roster: { speakers, audience, streams, speaking }, focused, select, participant, ref }: PeopleProps) {
  const [hideSpeakers, setHideSpeakers] = useState(false);
  const [hideAudience, setHideAudience] = useState(false);
  const summary = <span className="stageSpeakerSummary">
    {speakers.slice(0, 10).map((state) => <SpeakerFace key={state.user_id} channel={channel} state={state} />)}
    {speakers.length > 10 && <span><OverflowCount count={speakers.length - 10} /></span>}
    {streams.length > 0 && <span className="stageLive">{t("dI3q4h")}</span>}
  </span>;
  return <Scroller ref={ref} className="stagePeople">
    <Section label={t("CduOkx")} count={speaking} icon={MicrophoneIcon} collapsed={hideSpeakers} toggle={() => setHideSpeakers(!hideSpeakers)} summary={summary}>
      <div className="stageSpeakers">
        {streams.map((state) => <StreamTile key={`${state.user_id}:${state.session_id}`} channel={channel} state={state}
          focused={focused === state} select={(enabled) => select(enabled ? state : undefined)} />)}
        {speakers.map(participant)}
      </div>
    </Section>
    {!speaking && <Heading className="stageEmpty" variant="heading-lg/medium">{t("P63Z/o")}</Heading>}
    <Section label={t("3foUu5")} count={audience.length} icon={GroupIcon} collapsed={hideAudience} toggle={() => setHideAudience(!hideAudience)}>
      <div className="stageAudience">{audience.map(participant)}</div>
    </Section>
  </Scroller>;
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
    <h2>{stage?.topic ?? channel.name}</h2>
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

export function StageRoom({ channel }: { channel: Channel }) {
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
  const [selected, select] = useState<Pick<VoiceState, "user_id" | "session_id"> | undefined>(() => self ? useLiveVoice.getState().focus : undefined);
  const focused = selected && roster.streams.find((v) => v.user_id === selected.user_id && v.session_id === selected.session_id);
  if (selected && !focused) select(undefined);
  useStageWelcome();
  useLayoutEffect(() => {
    if (selected) people.current?.scrollTo({ top: 0 });
    if (connected && !placeholder) useLiveVoice.setState({ focus: selected && { ...selected, stream: true } });
  }, [connected, selected, placeholder]);
  if (!stage) return null;
  const starting = moderator && !live && !active?.backstage;
  const participant = (state: VoiceState) => <Participant key={state.user_id} channel={channel} stage={stage} state={state}
    moderate={moderator && !!self && state !== self}
    camera={self && state.self_video && stageRole(state) === "speaker" && !cameraHidden(state.user_id)
      ? <CameraTile key={state.session_id} channelId={channel.id} userId={state.user_id} self={state === self} /> : null} />;
  return <section className="stageRoom" aria-label={t("pNWst0")}>
    <div className="stageMain">
      <StageHeader channel={channel} stage={live} speaking={roster.speaking} listening={roster.audience.length}>
        {active && mayMute && !requests && <RequestsToggle channelId={channel.id} open={false} toggle={() => showRequests(true)} />}
      </StageHeader>
      {active && <VideoStageLimit channel={channel} />}
      {placeholder ? <WindowNotice entry={placeholder} /> : starting ?
        <StageStart channel={channel} onContinue={() => joinStage(channel, stage.id, { backstage: true })} /> : active ?
          <StagePeople ref={people} channel={channel} roster={roster} focused={focused} select={(state) => select(state && { user_id: state.user_id, session_id: state.session_id })}
            participant={participant} /> :
          <RoomLobby channel={channel} states={states.filter((state) => stageRole(state) === "speaker")} summary={speakingSummary(speakerNames)}
            button={button} notice={busy ? t("91WuJ9") : undefined} />}
      {active && <StageFooter channel={channel} call={active} live={live} stage={stage} self={self} moderator={moderator} starting={starting} prompt={!focused} />}
    </div>
    {requests && active && mayMute && <StageRequests channel={channel} stage={stage} close={() => showRequests(false)} />}
  </section>;
}

function StageFooter({ channel, call, live, stage, self, moderator, starting, prompt }: {
  channel: Channel; call: LiveCall; live?: StageInstance; stage: StageInstance; self?: VoiceState; moderator: boolean; starting: boolean; prompt: boolean;
}) {
  const child = useContext(CallWindowContext);
  const url = useCallURL(channel);
  const status = call.phase === "connected" ? !call.canHear ? t("btxSdB") : undefined : voiceStatus(call);
  return <footer className="stageFooter">
    {status && <span className="stageStatus body-sm/medium" role="status">{status}</span>}
    {!live && !starting && prompt && <div className="stagePrompts">
      <ChannelEventNotice channel={channel} />
      {moderator && <StartStageOption channel={channel} highlight />}
    </div>}
    <div className="callTray stageTray scroller-thin" role="group" aria-label={t("pkYeA6")}>
      {starting || !self ? <MusicControl channelId={channel.id} connected={call.phase === "connected"} /> :
        <StageControls key={stage.id} channel={channel} stage={stage} state={self} call={call} moderator={moderator} />}
      {!starting && <VideoMenu channel={channel} editStage={moderator && live ? () => openStageTopic(channel, live) : undefined} />}
      <span className="stageHangup callSplit"><DisconnectControl call={call} audience={!moderator && !!self && stageRole(self) !== "speaker"}
        end={moderator && live ? { label: t("K6/mk3"), item: { type: "item", id: "end-stage", label: t("Fmx5y/"),
          icon: CircleXIcon, color: "danger", action: () => openEndStage(live) } } : undefined} /></span>
      {child ? <WindowTools /> : <WindowToggle channelId={channel.id} />}
      {url && <Tooltip text={t("q5jLJB")}>
        <Anchor href={url} className="wc-focus-ring" aria-label={t("q5jLJB")}><LinkExternalSmallIcon size="refresh_sm" /></Anchor>
      </Tooltip>}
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

function Participant({ channel, stage, state, moderate, camera }: {
  channel: Channel; stage: StageInstance; state: VoiceState; moderate: boolean; camera: React.ReactNode;
}) {
  const user = useUser(state.user_id) ?? state.member?.user;
  const member = useMember(stage.guild_id, state.user_id) ?? state.member;
  const name = displayName(user, member) || state.user_id;
  const role = stageRole(state);
  const speaker = role === "speaker";
  const muted = useSessionMuted(state);
  const speech = useSpeakingProps(state.user_id, channel.id);
  const src = user ? displayAvatarURL(user, member, stage.guild_id, false, speaker ? 160 : 96) : defaultAvatarURL(state.user_id);
  const avatar = <Avatar src={src} size={speaker ? 80 : 48} aria-hidden />;
  const [pending, setPending] = useState(false);
  function change(action: "invite" | "dismiss" | "move") {
    setPending(true);
    void changeStageVoice(stage, state, action).catch(stageFailure).finally(() => setPending(false));
  }
  const host = useAccess(() => speaker && hasPermission(computePermissions(channel, state.user_id), STAGE_MODERATOR));
  return <div className="stageParticipant wc-focus-ring" role="group" aria-label={t("iC/x/Q", { username: name })} {...participantMenuProps(channel, state)} {...speech}>
    {camera ? <div className="stageCamera">{avatar}{camera}</div> : avatar}
    {host && <Tooltip text={t("GMZqSi")}><span className="stageHost" role="img" aria-label={t("GMZqSi")}><StageModeratorIcon size="xs" color="var(--white)" /></span></Tooltip>}
    <div className="stageName">
      <LocalMuteIcon userId={state.user_id} name={name} />
      {speaker && (state.mute || muted) && <MicrophoneSlashIcon size="xs" />}
      {speaker && <BackgroundWarning state={state} />}
      {moderate && role === "requested" && <Tooltip text={t("TYZgzW")}><span><HandRequestSpeakIcon size="xs" /></span></Tooltip>}
      <span title={name}>{name}</span>
    </div>
    {moderate && <div className="stageModerate">
      {role === "invited" ? t("PuLLzP") : <Tooltip text={speaker ? t("VK3vQy") : t("f0T7hI")}>
        <Button variant="secondary" size="small" icon={speaker ? StageMinusIcon : MicrophoneArrowRightIcon}
          disabled={pending} onClick={() => change(speaker ? "move" : "invite")} />
      </Tooltip>}
      {role === "requested" && <Tooltip text={t("moABMy")}>
        <Button variant="secondary" size="small" icon={XSmallIcon} disabled={pending} onClick={() => change("dismiss")} />
      </Tooltip>}
    </div>}
  </div>;
}
