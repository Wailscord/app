import { useContext, useEffect, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Checkbox, ContextMenu, Modal, Popout, Tooltip, type MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { BlurBackgroundIcon, EyeIcon, FlagIcon, GroupPlusIcon, LinkExternalSmallIcon, MoreHorizontalIcon, ScreenArrowIcon, SettingsIcon, UserPlusIcon, VideoIcon, VideoSlashIcon } from "@/icons";
import { isBlocked, isIgnored, useCall, useChannel, useCurrentUser, useRelationshipStore, useVoiceStateStore } from "@/stores";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { loadApplication } from "@/stores/applications";
import { isPrivateChannel } from "@/stores/channel";
import { cameraOff, setCameraHidden, setSharePreference, setVideosOnly, useParticipantVideo } from "@/stores/participantVideo";
import { useGuildSettings } from "@/stores/userGuildSettings";
import { useUserStore } from "@/stores/user";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { useConsoleEntries } from "@/views/menus/consoleTransfer";
import { channelNotificationEntry, report } from "@/views/menus/notifications";
import { openModal } from "@/views/menus/shared";
import { openStreamQualityUpsell } from "@/views/nitroSubscription/upsells";
import { openPeopleModal } from "@/views/profile/modalHost";
import { openSettings } from "@/views/settings/store";
import { refreshed } from "@/stores/copyRefresh";
import { setCallChatEnabled, useCallChatEnabled } from "./callChat";
import { callRegionAction } from "./callRegion";
import { useCallURL } from "./calls";
import { CallWindowContext } from "./detached/Controls";
import { setStreamDrawing } from "./drawing/preferences";
import { useAudio } from "./media";
import { getCallVideo, pictureConnection, privateCallRequest, useLiveVoice } from "./liveVoice";
import { CameraReview } from "./CameraReview";
import { changeScreenQuality, changeScreenSource, setShareHidden, toggleShareControl, useScreenShare } from "./shareScreen";
import { allowedQuality, frameRates, resolutions, type CustomQuality } from "./screenQuality";
import { TrayButton } from "./TrayButton";
import { useVoiceRegions } from "./voiceRegions";

function HidePreview({ account, share, close }: { account: string; share?: number; close(): void }) {
  const [skip, setSkip] = useState(false);
  const stale = useScreenShare(s => !!share && share !== s.share);
  useEffect(() => { if (stale) close(); }, [stale, close]);
  if (stale) return null;
  return <Modal title={t(share ? "/lFMWr" : "xzxhZS")} subtitle={t(share ? "xaOX7d" : "oU1p9O")} onClose={close}
    footerInput={<Checkbox labelType="secondary" checked={skip} onChange={setSkip}>{t("JdIQ/Y")}</Checkbox>} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button onClick={() => {
      if (share) setShareHidden(share, true, skip);
      else setCameraHidden(account, account, true, skip);
      close();
    }}>{t("BddRzS")}</Button>
  </>} />;
}

function useQualityItem(share: number | undefined): MenuEntry | undefined {
  const profile = useScreenShare(s => s.profile), perks = useLiveVoice(s => s.call?.screenPerks);
  if (!share || !profile) return;
  const choose = (quality: CustomQuality) => () => {
    if (share !== useScreenShare.getState().share) return;
    if (allowedQuality(quality, perks)) void changeScreenQuality(quality);
    else openStreamQualityUpsell();
  };
  const { resolution, fps } = profile;
  return { type: "item", id: "stream-settings-quality", label: t("ytAD9d"), children: [
    { type: "group", label: t("SkkeIt"), items: frameRates.map(value => ({ type: "radio", id: `stream-settings-fps-${value}`,
      label: t("bW+JCW", { value }), checked: fps === value, action: choose({ resolution, fps: value }) })) },
    { type: "group", label: t("rHyPXg"), items: resolutions.map(value => ({ type: "radio", id: `stream-settings-resolution-${value}`,
      label: value ? t("TEOC0I", { resolution: value }) : t("XjXqzh"), checked: resolution === value,
      action: choose({ resolution: value, fps: fps === 5 ? 30 : fps }) })) },
  ] };
}

export function useShareItems(account: string, channel: string, close: () => void, streamMenu: boolean | "minimal" = false) {
  const minimal = streamMenu === "minimal";
  const child = useContext(CallWindowContext);
  const share = useScreenShare(s => s.channelId === channel ? s.share : undefined);
  const hidden = useScreenShare(s => !!s.hidden);
  const { phase, sound } = useScreenShare();
  const quality = useQualityItem(share);
  const pause = useParticipantVideo(s => s.pausePreviewWhenUnfocused);
  const available = useLiveVoice(s => s.call?.channelId === channel && s.call.drawingAvailable);
  const drawing = useAudio(s => s.streamDrawingEnabled);
  const items: MenuEntry[] = [];
  if (!share) return items;
  const source: MenuEntry = { type: "item", id: "change-windows", label: t(minimal ? "eAktHv" : "qntSal"),
    icon: ScreenArrowIcon, action: () => { if (share === useScreenShare.getState().share) void changeScreenSource(); } };
  if (minimal && phase === "connected") items.push(source);
  if (streamMenu && phase === "connected" && quality) items.push(quality);
  if (streamMenu && phase === "connected" && sound) items.push({ type: "checkbox", id: "stream-settings-audio-enable", label: t(minimal ? "af2Tw1" : "ZJEHt7"),
    checked: sound === "on", action: () => { if (share === useScreenShare.getState().share) toggleShareControl("sound"); } });
  if (available) items.push({ type: "checkbox", id: "stream-settings-drawing-enable", label: t("rvEHMm"), checked: drawing,
    action: () => { if (share === useScreenShare.getState().share && useLiveVoice.getState().call?.drawingAvailable) setStreamDrawing(!drawing); } });
  if (streamMenu === true && phase === "connected") items.push(source);
  items.push({ type: "checkbox", id: "self-stream-hide", label: t("aol7iW"), checked: !hidden, action() {
    if (share !== useScreenShare.getState().share) return;
    if (hidden || useParticipantVideo.getState().skipConfirmation) return setShareHidden(share, !hidden);
    close();
    child?.surface.focus(true);
    openPeopleModal(dismiss => <HidePreview account={account} share={share} close={dismiss} />);
  }});
  if (streamMenu) items.push({ type: "checkbox", id: "self-stream-pause-preview-when-unfocused", label: t("vpzyht"), checked: pause,
    action: () => { if (share === useScreenShare.getState().share) setSharePreference(account, "pausePreviewWhenUnfocused", !pause); } });
  return items;
}

function useRestriction(user: string) {
  return useRelationshipStore(() => isBlocked(user) ? "4bDptI" : isIgnored(user) ? "pO68Oz" : undefined);
}

export function CameraIndicator({ user, className }: { user: string; className: string }) {
  const restriction = useRestriction(user);
  const hidden = useParticipantVideo(() => cameraOff(user));
  const Icon = hidden || restriction ? VideoSlashIcon : VideoIcon;
  return <Tooltip text={t(restriction ?? (hidden ? "PXMZ/+" : "FlNoSV"))}>
    <span role="img" className={className}><Icon size="xs" /></span>
  </Tooltip>;
}

function CallReview({ channel, connection, live, close }: { channel: string; connection: string; live: boolean; close(): void }) {
  const valid = useLiveVoice(s => pictureConnection(channel) === connection && s.camera === (live ? "on" : "off"));
  useEffect(() => { if (!valid) close(); }, [valid, close]);
  if (!valid) return null;
  return <CameraReview live={live} label={t(live ? "KQENhq" : "kgIe9a")} close={close} confirm={camera => {
    if (!live && pictureConnection(channel) === connection && useLiveVoice.getState().camera === "off") getCallVideo(channel)?.toggle(camera);
  }} />;
}

export function openCallCamera(channel: string) {
  const connection = pictureConnection(channel), { camera } = useLiveVoice.getState();
  if (!connection || camera !== "on" && camera !== "off") return;
  openPeopleModal((close) => <CallReview channel={channel} connection={connection} close={close} live={camera === "on"} />);
}

export function useVideoItems(account: string, user: string, channel: string, close: () => void, stage = false) {
  const self = account === user;
  const share = useShareItems(account, channel, close);
  const child = useContext(CallWindowContext);
  const camera = useLiveVoice(s => s.camera);
  const connection = self && pictureConnection(channel);
  const restriction = useRestriction(user);
  const hidden = useParticipantVideo(() => cameraOff(user));
  const only = useParticipantVideo((s) => s.videosOnly.has(channel));
  const items: MenuEntry[] = [];
  if (self) items.push({
    type: "checkbox", id: "self-video-hide", label: t("MH8ESU"), checked: !hidden,
    action() {
      if (hidden || useParticipantVideo.getState().skipConfirmation) return setCameraHidden(account, user, !hidden);
      close();
      openPeopleModal((dismiss) => <HidePreview account={account} close={dismiss} />);
    },
  });
  else items.push({
    type: "checkbox", id: "disable-video", label: t("4MMsWF"), checked: hidden || !!restriction,
    disabled: !!restriction, subtext: restriction && t(restriction), action: () => setCameraHidden(account, user, !hidden),
  });
  if (connection && (camera === "on" || camera === "off")) {
    const live = camera === "on";
    items.push({ type: "item", id: "change-video-background", label: t(live ? "mZKxHb" : "vkV93/"),
      icon: live ? BlurBackgroundIcon : EyeIcon, action: () => {
        close();
        if (pictureConnection(channel) !== connection || useLiveVoice.getState().camera !== camera) return;
        child?.surface.focus(true);
        openCallCamera(channel);
      } });
  }
  if (self) items.push(...share);
  if (!stage) items.push({
    type: "checkbox", id: "no-video-hide", label: t("BL8ss6"), checked: !only,
    action: () => setVideosOnly(account, channel, !only),
  });
  return items;
}

function useCallRegion(id: string): MenuEntry | undefined {
  const call = useCall(id);
  const allowed = useCallURL(useChannel(id));
  const local = useVoiceStateStore(() => getLocalVoiceState(null)?.channel_id === id);
  const connected = useLiveVoice((s) => s.call?.channelId === id && s.call.phase === "connected");
  const change = call && allowed && local && connected ? callRegionAction(id) : undefined;
  const regions = useVoiceRegions(change ? null : undefined);
  if (!call || !change) return;
  const selected = call.region_updated && regions ? call.region : null;
  return {
    type: "item", id: "region-select", label: t("w8gMqh"), disabled: !regions?.length,
    subtext: selected == null ? t("JEmsap") : regions?.find((r) => r.id === selected)?.name ?? selected,
    children: regions?.map(({ id, name }) => ({
      type: "radio", id: `region-${id}`, label: name, checked: id === (selected ?? "automatic"),
      action: () => { void change(id); },
    })),
  };
}

function joinPrivate(channel: Channel) {
  privateCallRequest(channel, "join")?.connect();
}

async function reportActivity(id: string, channelId: string) {
  const owner = useUserStore.getState().authSession;
  if (!owner) return;
  const app = await loadApplication(id);
  if (useUserStore.getState().authSession !== owner) return;
  openModal((close) => <ReportApp app={app} source={{ entrypoint: "activity_ui_channel_call", channelId }} owner={owner} onClose={close} />);
}

interface VideoMenuProps {
  channel: Channel;
  invite?(): void;
  inApp?: boolean;
  url?: string;
  grid?: { checked: boolean; toggle(): void };
  editStage?(): void;
}

function VideoOptions({ account, channel, close, invite, inApp, url, grid, editStage }: VideoMenuProps & { account: string; close(): void }) {
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const video = useVideoItems(account, account, channel.id, close, stage);
  const region = useCallRegion(channel.id);
  useGuildSettings(stage ? channel.guild_id : null);
  const previews = useCallChatEnabled(channel.id);
  const transfer = useConsoleEntries(channel, isPrivateChannel(channel) ? joinPrivate : undefined);
  const activity = useMainActivityStore((s) => s.room?.channelId === channel.id ? s.launch?.applicationId : undefined);
  const items: MenuEntry[] = [];
  if (invite) items.push({ type: "item", id: "invite-friends", icon: inApp ? GroupPlusIcon : UserPlusIcon, label: t(inApp ? "OzOM/q" : "EE+P0H"), action: invite }, { type: "separator" });
  if (stage) {
    if (editStage) items.push({ type: "item", id: "edit-stage", label: t(refreshed("I+9bLx", "Igz4Uk")), action: editStage });
    const notifications = channelNotificationEntry(channel);
    if (notifications) items.push(notifications);
  }
  if (grid) items.push({ type: "checkbox", id: "call-grid-view", label: t("3jrUBj"), checked: grid.checked, action: grid.toggle });
  items.push(...video);
  if (stage || channel.type === ChannelType.GUILD_VOICE) items.push({
    type: "checkbox", id: "show-call-chat-toasts", label: t("5NL5vT"), checked: previews,
    action: () => setCallChatEnabled(account, channel.id, !previews),
  });
  items.push({ type: "separator" }, { type: "item", id: "voice-and-video-settings", icon: SettingsIcon,
    label: t("dsXapM"), action: () => openSettings("voice-video") });
  if (url) items.push({ type: "item", id: "open-in-browser", icon: LinkExternalSmallIcon, label: t("q5jLJB"), action: () => void Browser.OpenURL(url) });
  if (region) items.push(region);
  if (transfer.length) items.push({ type: "separator" }, ...transfer);
  if (activity) items.push({ type: "separator" }, { type: "item", id: "report-app", label: t("NgA5vp"), icon: FlagIcon, color: "danger",
    action: () => report(reportActivity(activity, channel.id)) });
  return <ContextMenu inline items={items} aria-label={t("FTLzdR")} onClose={close} />;
}

export function VideoMenu(props: VideoMenuProps) {
  const me = useCurrentUser();
  return me && <Popout position="top" align="right" spacing={16} animation="fade" renderPopout={({ closePopout }) =>
    <VideoOptions account={me.id} {...props} close={closePopout} />}>
    <TrayButton icon={MoreHorizontalIcon} label={t("PdRCRg")} aria-haspopup="menu" />
  </Popout>;
}
