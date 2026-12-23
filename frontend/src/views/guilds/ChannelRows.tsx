import { useRef, useState, type MouseEvent } from "react";
import { OverflowCount, Avatar, Badge, Clickable, NewBadge, Popout, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, type Channel, type Guild, type VoiceState } from "@/discord/types";
import { Slot } from "@/extensions/Slot";
import { ChatIcon, CircleErrorIcon, DoorExitIcon, HeadphonesDenyIcon, HeadphonesIcon, HeadphonesSlashIcon, MicrophoneDenyIcon, MicrophoneSlashIcon, SettingsIcon, SoundboardSlashIcon, StageLockIcon, UserPlusIcon, VoiceLockIcon, VoiceNormalIcon } from "@/icons";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { preventTabAutoscroll, tabClick } from "@/router/channelTabs";
import { computePermissions, getChannel, getChannelUnreadState, getVoiceStatesForChannel, hasJoinedThread, isCategoryOrChannelMuted, isForumLike, isGuildOrCategoryOrChannelMuted, isMuted, isThread, isVoiceChannel, resolveUnreadSetting, UnreadSetting, useActiveThreads, useCan, useMember, useSelectedChannelId, useUser, useVoiceStateStore } from "@/stores";
import { activeChannelEvent } from "@/stores/actions/eventLifecycle";
import { closeMainActivity, useMainActivityStore } from "@/stores/actions/mainActivity";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useGuildEvents } from "@/stores/events";
import { FAVORITES } from "@/stores/favorites";
import { newPostCount, unreadPostCount } from "@/stores/forumNew";
import { useVoiceNamesHidden } from "@/stores/local";
import { isForumPost } from "@/stores/channel";
import { isNewChannel } from "@/stores/optInSections";
import { stageRole, useStage } from "@/stores/stage";
import { useUserStore } from "@/stores/user";
import { noRooms, type ChannelRoom } from "@/stores/channelRooms";
import { canEditChannel, channelBarrier, isThreadListed, useAccess } from "@/stores/channelAccess";
import { Permissions, displayName, displayAvatarURL } from "@/utils";
import { voiceChannelFull } from "@/utils/voiceCapacity";
import { GameThreadActions } from "@/views/audio/GameVoice";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { participantMenuProps } from "@/views/audio/ParticipantMenu";
import { useSpeakingProps } from "@/views/audio/speaking";
import { useVoiceShake } from "@/views/party/triggers";
import { useVoiceUserStatus } from "@/views/audio/voiceUserStatus";
import { WatchingIndicator } from "@/views/audio/StreamViewers";
import { CameraIndicator } from "@/views/audio/VideoMenu";
import { ChannelContextMenu, openInviteModal } from "@/views/menus";
import { MoreThreads } from "@/views/threads/MoreThreads";
import { UserPopout } from "@/views/profile";
import { ChannelIcon, hasPrivateOverwrite } from "./ChannelIcon";
import { channelAccessibleName, channelIconName } from "./channelNames";
import { ChannelActionModal, canOpenChannelSettings } from "./ChannelActionModal";
import { ChannelActivityPreview, RoomBadges } from "./ChannelActivityPreview";
import { VoiceChannelInfo, useCategoryVoiceStates, useSidebarVoiceStates, useVoiceDescription } from "./VoiceChannelInfo";
import { VoiceWaveform, useVoiceWaveTreatment } from "./VoiceWaveform";
import { activateVoiceRow } from "./voiceChannelEntry";
import { VoiceInviteSuggestions } from "./VoiceInviteSuggestions";
import { VoiceStatus } from "./VoiceStatus";
import { VoiceActivityIcons, VoiceUserPreview } from "./VoiceUserPreview";

interface RowProps {
  channel: Channel; guild: Guild; thread?: boolean; last?: boolean; rooms?: readonly ChannelRoom[]; collapsed?: boolean;
  favorite?: { threads: Channel[]; name?: string };
  suggested?: boolean;
}

export function ChannelRow(props: RowProps) {
  return isVoiceChannel(props.channel) ? <VoiceRow {...props} /> : <Row {...props} />;
}

function VoiceRow(props: RowProps) {
  const { channel, guild, rooms = noRooms } = props;
  useVoiceSessionId();
  useGuildEvents(guild.id);
  const here = useVoiceStateStore(() => getLocalVoiceState(guild.id)?.channel_id === channel.id);
  const calling = useLiveVoice(s => s.call?.channelId === channel.id);
  const connected = calling || here;
  const allowed = useAccess(() => !channelBarrier(channel, guild.id));
  const permission = useAccess(() => computePermissions(channel));
  const locked = !allowed || (permission & Permissions.CONNECT) === 0n;
  const full = useVoiceStateStore(() => !locked && !connected && voiceChannelFull(guild, channel, getVoiceStatesForChannel(channel.id), permission));
  const event = allowed && !!activeChannelEvent(channel.id);
  const states = useSidebarVoiceStates(channel);
  const wave = useVoiceWaveTreatment(guild.id);
  const compact = useVoiceNamesHidden(channel.id);
  const stage = useStage(channel.id);
  const details = useVoiceDescription(channel, rooms);
  const live = allowed && channel.type === ChannelType.GUILD_VOICE && channel.voice_start_time != null;
  const [, setFocusedAt] = useState<number>();
  const action = locked || connected ? undefined : full ? t("rZfiNq") : channel.type === ChannelType.GUILD_VOICE ? t("gpqgah")
    : stage && !guild.features.includes("INTERNAL_EMPLOYEE_ONLY") ? t("7vb2cc") : undefined;
  const treatment = channel.type === ChannelType.GUILD_VOICE ? wave : 0;
  return <Row {...props} collapsed={props.collapsed || compact} voice={{ connected, locked, full, action, details, event, live, states,
    treatment, refresh: live ? () => setFocusedAt(Date.now()) : undefined }} />;
}

interface VoiceRowState {
  connected: boolean; locked: boolean; full: boolean; event: boolean; live: boolean; action?: string; details?: string; refresh?(): void;
  states: readonly VoiceState[]; treatment: number;
}

function EditButton({ channel, onClick }: { channel: Channel; onClick(): void }) {
  const label = t(isForumPost(channel, getChannel(channel.parent_id)) ? "NP1yHG" : isThread(channel) ? "2Mk1TP" : "3gUsJb");
  return <Tooltip text={label}><button className="vc_iconItem vc_iconBase vc_iconNoChannelInfo" aria-label={label} onClick={onClick}><SettingsIcon size="xs" className="vc_actionIcon" /></button></Tooltip>;
}

function channelTabGesture(event: MouseEvent<HTMLAnchorElement>, path: string) {
  if ((event.target as Element).closest("button, .ch_children, [role=button]")) {
    preventTabAutoscroll(event);
    return;
  }
  tabClick(event, path);
}

function rowMode({ id, guild_id }: Channel, unread: boolean, selected: boolean, voice?: VoiceRowState) {
  if (selected) return "ch_modeSelected vc_selectedChannel";
  if (voice?.connected) return "ch_modeConnected";
  if (voice?.locked) return "ch_modeLocked";
  if (isCategoryOrChannelMuted(guild_id, id)) return "ch_modeMuted";
  if (unread && !isMuted(guild_id)) return "ch_modeUnreadImportant";
}

function Row({ channel, guild, thread = false, last = true, rooms = noRooms, collapsed = false, favorite, suggested = false, voice }: RowProps & { voice?: VoiceRowState }) {
  const selectedId = useSelectedChannelId();
  const selected = selectedId === channel.id;
  const { unread: unmutedUnread, mentionCount: mentions, highImportanceMentionCount } = getChannelUnreadState(channel.id);
  const unread = unmutedUnread || mentions > 0;
  const muted = isGuildOrCategoryOrChannelMuted(guild.id, channel.id);
  const canManage = useAccess(() => canEditChannel(channel));
  const canOpen = useAccess(() => canOpenChannelSettings(channel));
  const canInvite = useCan(Permissions.CREATE_INSTANT_INVITE, channel);
  const active = useActiveThreads(guild.id, channel.id);
  const threads = favorite ? favorite.threads : active.length ? active.filter((c) => isThreadListed(c, selectedId) || suggested && hasJoinedThread(c)) : active;
  const [editing, setEditing] = useState(false);
  const mode = rowMode(channel, unread, selected, voice);
  const roomTarget = useRef<HTMLDivElement>(null);
  const preview = !voice && rooms.length > 0;
  const badges = !mentions && rooms.length ? <RoomBadges rooms={rooms} /> : null;
  const occupied = voice && voice.treatment !== 0 && voice.states.length > 0;
  const icon = cx("ch_icon", (occupied || voice?.live) && "vc_iconLive", voice?.event && "ch_activeEvent");
  const LockedIcon = channel.type === ChannelType.GUILD_STAGE_VOICE ? StageLockIcon : VoiceLockIcon;
  const path = channelPath(favorite ? FAVORITES : guild.id, channel.id);
  const name = favorite?.name ?? channel.name;
  const label = channelAccessibleName(channel, name ?? "", { mentionCount: mentions, unread, details: voice?.details, activitiesCount: preview ? rooms.length : 0 }).join(", ");
  const iconName = channelIconName(channel, { guild, locked: voice?.locked, threads: active.length > 0 });
  const openTab = (event: MouseEvent<HTMLAnchorElement>) => channelTabGesture(event, path);
  return <>
    <li className={cx("vc_containerDefault", occupied && voice.treatment === 1 && "vc_highlight")} data-channel-row={channel.id} data-voice-row={isVoiceChannel(channel) || undefined} data-move-row={thread ? undefined : channel.id}
      data-unread={unread && !selected && !muted} data-mentions={mentions}>
      {thread && <svg className="spine_spine" width={10} height={19} viewBox="0 0 10 19" fill="none" aria-hidden><path d="M0 13H2c0 1.6569 1.3432 3 3 3v2c-2.7614 0-5-2.2386-5-7ZM0 2H2V13H0V2ZM2 2H0C0 1.4477.4477 1 1 1c.5523 0 1 .4477 1 1ZM6 18V16H9v2H6Zm3 0V16s1 0 1 1-1 1-.989 1.004ZM6 16v2H5V16H6Z" fill="currentColor" /></svg>}
      {thread && !last && <svg className="spine_spine spine_invertedSpine" style={{ transform: "rotateX(180deg) translateY(-9px)" }} width={10} height={19} aria-hidden><path d="M1 0V19" stroke="currentColor" strokeWidth={2} /></svg>}
      <div ref={roomTarget} className={cx("ch_wrapper vc_iconVisibility", thread && "ch_typeThread", voice?.connected && "vc_connected", mode)}
        onContextMenu={(e) => openContextMenu(e, (close) => <ChannelContextMenu channel={channel} onClose={close} />)}>
        {unread && !selected && !muted && <div className="ch_unread ch_unreadImportant" />}
        <a className="ch_link" draggable={!thread && (favorite != null || canManage)} href={voice ? undefined : path} tabIndex={voice ? 0 : undefined}
          onClickCapture={openTab} onAuxClick={openTab} onMouseDown={preventTabAutoscroll}
          data-list-item-id={`channels___${channel.id}`} role="treeitem" aria-current={selected ? "page" : undefined} aria-selected={selected}
          aria-label={label} aria-description={voice?.action}
          aria-keyshortcuts={preview ? "ArrowRight" : undefined}
          onFocus={voice?.refresh}
          onKeyDown={voice ? e => {
            if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            if (!e.repeat) activateVoiceRow(channel, false, e.nativeEvent);
          } : undefined}
          onClick={e => {
            if (voice) {
              if (!e.defaultPrevented && e.button === 0 && !(e.target as Element).closest("button, .ch_children, a[href], [role=button]")) {
                activateVoiceRow(channel, false, e.nativeEvent);
              }
              return;
            }
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); navigate(path); }
          }}>
          <div className="ch_linkTop">{!thread && <Tooltip text={iconName} shouldShow={iconName != null} delay={500} labelChild={false}><div className="ch_iconContainer" role="img" aria-label={iconName ? `${iconName} icon` : undefined}>
            {voice?.treatment && !voice.locked ? <VoiceWaveform className={icon} locked={hasPrivateOverwrite(channel)} count={voice.states.length} /> : null}
            {voice?.locked ? <LockedIcon className={icon} size="refresh_sm" /> : !occupied && <ChannelIcon channel={channel} guild={guild} className={icon} />}
          </div></Tooltip>}
          {voice?.full ? <Tooltip text={t("rZfiNq")} labelChild={false}><div className="ch_name">{name}</div></Tooltip> : <div className="ch_name">{name}</div>}
          <Slot name="channel.decorations" props={{ channel }} />
          <div className="ch_children" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
            {thread && <GameThreadActions thread={channel} />}
            {channel.type === ChannelType.GUILD_APP && <CloseApp channelId={channel.id} />}
            {voice && !voice.locked && <Tooltip text={t("ZXxLQg")}><button type="button" className="vc_iconItem vc_iconBase vc_iconNoChannelInfo" aria-label={t("ZXxLQg")}
              onClick={e => activateVoiceRow(channel, true, e.nativeEvent)}><ChatIcon size="xs" className="vc_actionIcon" /></button></Tooltip>}
            {!isThread(channel) && canInvite && <Tooltip text={t("0jeAXt")}><button className="vc_iconItem vc_iconBase vc_iconNoChannelInfo" aria-label={t("0jeAXt")} onClick={() => openInviteModal(guild, channel)}><UserPlusIcon size="xs" className="vc_actionIcon" /></button></Tooltip>}
            {canOpen && <EditButton channel={channel} onClick={() => setEditing(true)} />}
            {mentions > 0 ? <div className="vc_channelInfo mb_mentionsBadge"><Badge count={mentions} lowImportance={highImportanceMentionCount === 0} /></div>
              : voice ? <VoiceChannelInfo channel={channel} selected={selected} collapsed={collapsed}>{badges}</VoiceChannelInfo>
              : badges ? <div className="vc_channelInfo">{badges}</div> : !thread && <ChannelNews channel={channel} muted={muted} fresh={suggested && isNewChannel(channel)} />}
          </div></div>
          {voice && <VoiceStatus id={channel.id} rooms={rooms} collapsed={collapsed} />}
        </a>
      </div>
      {!preview && !voice && !thread && active.length > 0 && <MoreThreads channel={channel} listed={threads} target={roomTarget} />}
      {preview && <ChannelActivityPreview channel={channel} rooms={rooms} target={roomTarget} />}
      {voice && voice.states.length > 0 && <VoiceUsers channel={channel} states={voice.states} rooms={rooms} collapsed={collapsed} />}
    </li>
    {!thread && threads.length > 0 && <li className="thr_container"><ul role="group" aria-label={t("EiyIi6", { channelName: channel.name })}><div className="spine_spineBorder" style={{ bottom: 24 }} />{threads.map((c, i) => <ChannelRow key={c.id} channel={c} guild={guild} favorite={favorite && { threads: [] }} thread last={i === threads.length - 1} />)}</ul></li>}
    {editing && <ChannelActionModal channel={channel} onClose={() => setEditing(false)} />}
  </>;
}

function ChannelNews({ channel, muted, fresh }: { channel: Channel; muted: boolean; fresh: boolean }) {
  if (fresh) return <div className="vc_channelInfo"><NewBadge /></div>;
  if (muted || !isForumLike(channel)) return null;
  const count = resolveUnreadSetting(channel) === UnreadSetting.ALL_MESSAGES ? newPostCount(channel) : 0;
  if (count) return <div className="vc_channelInfo"><Text variant="body-xs/semibold" color="text-brand">{t("GkAbqY", { count: shortCount(count) })}</Text></div>;
  const unread = unreadPostCount(channel);
  return unread ? <div className="vc_channelInfo"><Text variant="body-xs/semibold" color="text-muted">{shortCount(unread)}</Text></div> : null;
}

const shortCount = (count: number) => count < 1000 ? `${count}` : `${Math.min(Math.floor(count / 1000), 9)}k+`;

function CloseApp({ channelId }: { channelId: string }) {
  const launch = useMainActivityStore((s) => s.launch?.destination?.channelId === channelId && s.launch.destination.appChannel ? s.launch : null);
  if (!launch) return null;
  return <Tooltip text={t("VkMnR2")}><button type="button" className="vc_iconItem vc_iconBase vc_iconNoChannelInfo" aria-label={t("VkMnR2")} onClick={() => closeMainActivity(launch)}>
    <DoorExitIcon size="xs" className="vc_actionIcon" />
  </button></Tooltip>;
}

function SummaryUser({ guildId, state }: { guildId: string; state: VoiceState }) {
  const user = useUser(state.user_id) ?? state.member?.user;
  const member = useMember(guildId, state.user_id) ?? state.member;
  if (!user) return null;
  return <Popout position="right" renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={guildId} onClose={closePopout} />}>
    <button className="vc_summaryAvatar wc-focus-ring" aria-label={displayName(user, member)}>
      <Avatar size={24} src={displayAvatarURL(user, member, guildId)} />
    </button>
  </Popout>;
}

export function CategoryVoiceSummary({ guildId, channels, selected, connected }: {
  guildId: string; channels: readonly Channel[]; selected?: string | null; connected?: string | null;
}) {
  const states = useCategoryVoiceStates(guildId, channels, selected, connected);
  const wave = useVoiceWaveTreatment(guildId);
  if (!states.length) return null;
  const visible = states.length > 8 ? states.slice(0, 7) : states;
  return <li className="gcl_voiceUserSummary" role="group">
    {wave ? <VoiceWaveform className="vc_summaryIcon vc_iconLive" count={1} /> : <VoiceNormalIcon className="vc_summaryIcon" />}
    {visible.map(state => <SummaryUser guildId={guildId} key={state.user_id} state={state} />)}
    {visible.length < states.length && <span className="vc_summaryMore"><OverflowCount count={states.length - visible.length} /></span>}
  </li>;
}

type Roster = { channel: Channel; rooms: readonly ChannelRoom[]; collapsed: boolean };

function VoiceUsers({ channel, rooms, states, collapsed }: Roster & { states: readonly VoiceState[] }) {
  const speakers = channel.type === ChannelType.GUILD_STAGE_VOICE ? states.filter(state => stageRole(state) === "speaker") : states;
  const audience = states.length - speakers.length;
  const visible = collapsed && speakers.length > 7 ? speakers.slice(0, 6) : speakers;
  const label = audience ? t("+v2pN2", { count: audience }) : undefined;
  return <div className={cx("vu_list vl_list", collapsed ? "vu_listCollapse vl_collapsed" : "vu_listDefault")} role="group">
    {visible.map(state => <VoiceUser key={state.user_id} state={state} channel={channel} rooms={rooms} collapsed={collapsed} />)}
    {audience ? <div className={cx("vur_audienceContainer", collapsed && "vur_audienceContainerCollapsed")}>
      <span className="vur_audienceIconContainer"><HeadphonesIcon className="vur_audienceIcon" /></span>
      <span className="body-sm/medium" aria-label={collapsed ? label : undefined}>{collapsed ? audience : label}</span>
    </div> : visible.length < speakers.length && <div className="vur_moreContainer body-sm/medium"><OverflowCount count={speakers.length - visible.length} /></div>}
    {!collapsed && <VoiceInviteSuggestions channel={channel} />}
  </div>;
}

function VoiceUser({ state, channel, rooms, collapsed }: Roster & { state: VoiceState }) {
  const { status, microphone, headphones, lost, denied, soundboard } = useVoiceUserStatus(state);
  const speech = useSpeakingProps(state.user_id, channel.id);
  const row = useRef<HTMLDivElement>(null);
  useVoiceShake(row, speech != null);
  const user = useUser(state.user_id) ?? state.member?.user;
  const member = useMember(channel.guild_id, state.user_id) ?? state.member;
  const session = useVoiceSessionId(), account = useUserStore((s) => s.currentUserId);
  if (user == null) return null;
  const elsewhere = user.id === account && !!session && state.session_id !== session;
  const name = displayName(user, member);
  const guest = ((member?.flags ?? 0) & 16) !== 0;
  const content = <Popout position="right" renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
    <Clickable ref={row} className={cx("vu_voiceUser vu_clickable vu_userSmall wc-focus-ring", collapsed && "vu_overlap")} data-user-id={user.id} aria-label={status ? t("1+MVBP", { userName: name, status }) : name} {...participantMenuProps(channel, state)} {...speech}>
      <div className={cx("vu_content", collapsed && "vu_contentCollapsed")}>
        {!collapsed && speech?.["data-priority"] && <Tooltip text={t("BVK71i")}>
          <div className="vu_iconPriortySpeaker" />
        </Tooltip>}
        <Avatar className={collapsed ? "vu_avatar vu_avatarSmall" : "vur_userAvatar"} src={displayAvatarURL(user, member, channel.guild_id)} size={24} />
        {!collapsed && <><div className={cx("vu_username", speech && "vu_usernameSpeaking")}>{name}{guest && <span className="vu_guest">{"\u00a0"}{t("pFO/Ph")}</span>}</div>
        <div className="vu_icons"><div className="vu_iconGroup">
          <VoiceActivityIcons channel={channel} user={user} state={state} rooms={rooms} />
          <WatchingIndicator state={state} className="vu_icon vu_iconTooltipContainer" />
          {state.self_stream && <span className="guilds-live">LIVE</span>}
          {state.self_video && <CameraIndicator user={user.id} className="vu_icon vu_iconTooltipContainer" />}
          {lost && <Tooltip text={t("HFwRpk")}><span role="img" className="vu_icon vu_iconTooltipContainer"><CircleErrorIcon size="xs" color="var(--status-warning-background)" /></span></Tooltip>}
          {soundboard && <Tooltip text={t("9bJYWN")}><span role="img" className="vu_icon vu_iconTooltipContainer"><SoundboardSlashIcon size="xs" /></span></Tooltip>}
          {microphone && <Tooltip text={microphone}><span role="img" className="vu_icon vu_iconTooltipContainer">
            {denied ? <MicrophoneDenyIcon size="xs" className={cx(state.mute && "vu_iconServer")} /> : <MicrophoneSlashIcon size="xs" />}</span></Tooltip>}
          {headphones && <Tooltip text={headphones}><span role="img" className="vu_icon vu_iconTooltipContainer">
            {state.deaf ? <HeadphonesDenyIcon size="xs" className="vu_iconServer" /> : <HeadphonesSlashIcon size="xs" />}</span></Tooltip>}
        </div></div></>}
      </div>
    </Clickable>
  </Popout>;
  return elsewhere ? <Tooltip text={t("IyYqqY")} position="right" labelChild={false}><div>{content}</div></Tooltip>
    : <VoiceUserPreview channel={channel} user={user} state={state} rooms={rooms}>{content}</VoiceUserPreview>;
}
