import { useRef, useState } from "react";
import { Button, ConfirmModal, ContextMenu, KeyCombo, Text, Tooltip, openContextMenu, type MenuEntry } from "@/components/common";
import { HeadphonesSlashIcon, KeyboardIcon, MicrophoneSlashIcon, MicrophoneWarningIcon, VoiceNormalIcon, WindowLaunchIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { isTalkBinding, useKeybinds } from "@/keybinds";
import { channelPath, navigate } from "@/router";
import { switchToOpenChannelTab } from "@/router/channelTabs";
import { useChannel, useVoiceStatesForChannel, useVoiceStateStore } from "@/stores";
import { useCan } from "@/stores/permission";
import { useRolePreview } from "@/stores/rolePreview";
import { Permissions } from "@/utils/permissions";
import { inVoice } from "@/stores/voiceState";
import { useProto } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import { DeviceSuggestions } from "./DevicePrompt";
import { useLiveVoice, type LiveCall } from "./liveVoice";
import { setPushToTalk, useAudio } from "./media";
import { ScreenShare, ScreenSharePanel, useCallName } from "./ScreenShare";
import { StreamPrompt } from "./StreamNotice";
import { StreamRequestReminder } from "./StreamRequest";
import { VoiceConnection } from "./VoiceConnection";
import { VoicePeerNotice } from "./VoicePeerWarning";
import { CameraControl } from "./CallCamera";
import { VoiceSoundboard } from "./VoiceSoundboard";
import { DisconnectControl } from "./DisconnectControl";
import { VoiceIntro } from "./VoiceIntro";
import { VoiceUsers } from "./VoiceUsers";
import { useCallWindow } from "./detached/Controls";
import { detachCall, useWindowAccess } from "./detached/windows";
import "./voicePanel.css";

export function useVoiceSession(channelId: string) {
  const call = useLiveVoice((s) => s.call);
  const busy = useVoiceStateStore(() => !!call || inVoice());
  return { active: call?.channelId === channelId ? call : null, busy };
}

const connecting: Record<NonNullable<LiveCall["step"]>, MessageKey> = {
  awaiting: "uQle7a", authenticating: "GxXwE2", media: "Gp51dl", noRoute: "mGhOIi", disconnected: "M7LDmE",
};

export function voiceStatus(call: LiveCall, hasVideo = false) {
  if (call.phase === "connected") return t(hasVideo ? "HtVOdd" : "daXg45");
  return t(call.phase === "securing" ? "Gp51dl" : call.step ? connecting[call.step] : "MzW9sN");
}

export function VoicePanel() {
  const call = useLiveVoice((s) => s.call);
  return call && <>
    <RoleVoiceWarning key={call.channelId} channelId={call.channelId} />
    {call.phase === "connected" && <VoicePeerNotice channelId={call.channelId} />}
    {call.phase === "connected" && !call.stageId && <StreamRequestReminder channelId={call.channelId} />}
    <StreamPrompt channelId={call.channelId} />
    <ScreenSharePanel />
    {call.phase === "connected" && <DeviceSuggestions channelId={call.channelId} />}
    <ConnectedPanel call={call} />
  </>;
}

function RoleVoiceWarning({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId);
  const preview = useRolePreview(channel?.guild_id);
  const visible = useCan(Permissions.VIEW_CHANNEL, channel);
  const warning = visible ? "br8H2N" : "efjuQJ";
  const [dismissed, setDismissed] = useState<{ preview: typeof preview; warning: string }>();
  if (!preview || (dismissed?.preview === preview && dismissed.warning === warning)) return null;
  return <div className="voiceRoleWarning">
    <Text role="status" variant="body-sm/normal">{t(warning)}</Text>
    <Button size="small" fullWidth onClick={() => setDismissed({ preview, warning })}>{t("WAI6xu")}</Button>
  </div>;
}

function TalkRequired() {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return <ConfirmModal title={t("NYklhr")} confirmText={t("E3Y7NH")} cancelText={t("UYW0dz")}
    onConfirm={() => setPushToTalk(true)} onClose={() => setDismissed(true)}>
    {t("EJ26Oh")}
  </ConfirmModal>;
}

function TalkControl({ blocked }: { blocked: boolean }) {
  const held = useLiveVoice((s) => s.talkKey);
  const binding = useKeybinds((bindings) => bindings.find(isTalkBinding));
  const shortcut = held ?? binding?.shortcut;
  const warning = blocked ? t("NYklhr") : !shortcut ? t("lQiCJ6") : null;
  const label = warning ?? (held ? t("c1qUOQ", { keybind: held }) : `${t("Q8gkVL")} (${shortcut})`);
  const Icon = warning ? MicrophoneWarningIcon : KeyboardIcon;
  return <>
    <Tooltip text={warning ?? <>{t("Q8gkVL")} {shortcut && <KeyCombo shortcut={shortcut} />}</>}>
      <button type="button" className="pbtn_button pbtn_enabled voiceTalkControl wc-focus-ring" aria-label={label}
        data-warning={!!warning} data-active={!!held} onClick={() => openSettings("input-mode")}>
        <Icon size="refresh_sm" />
      </button>
    </Tooltip>
    {blocked && <TalkRequired />}
  </>;
}

function ConnectedPanel({ call }: { call: LiveCall }) {
  const camera = useLiveVoice((s) => s.camera !== "unavailable");
  const channel = useChannel(call.channelId);
  const showMedia = call.phase === "connected" && (!call.stageId || call.canSpeak && (call.canShare || camera));
  const panel = useRef<HTMLDivElement>(null);
  return <div ref={panel} className="voicePanel">
    <ConnectionRow call={call} />
    {channel && call.phase === "connected" && <VoiceUsers channel={channel} />}
    {!call.stageId && <VoiceIntro target={panel} />}
    {showMedia && <div className="voiceMediaActions">
      <CameraControl channelId={call.channelId} labelled={!!call.stageId} />
      <ScreenShare call={call} sidebar labelled={!!call.stageId} />
      {!call.stageId && <VoiceSoundboard call={call} />}
    </div>}
  </div>;
}

function PanelMenu({ channelId, canPop, close }: { channelId: string; canPop: boolean; close(): void }) {
  const [users, showUsers] = useProto(["debug", "rtcPanelShowVoiceStates"], false);
  const items: MenuEntry[] = [{ type: "checkbox", id: "show-voice-states", label: t("vkbSB0"), checked: users, action: () => showUsers(!users) }];
  if (canPop) items.unshift({ type: "item", id: "popout-call", label: t("JzWezz"), icon: WindowLaunchIcon, action: () => detachCall({ channelId }) });
  return <ContextMenu onClose={close} aria-label={t("ogxXGq")} items={items} />;
}

function ConnectionRow({ call }: { call: LiveCall }) {
  const channel = useChannel(call.channelId);
  const name = useCallName(channel);
  const pushToTalk = useAudio((s) => s.pushToTalk);
  const popped = useCallWindow(call.channelId);
  const canPop = useWindowAccess(call.channelId);
  const video = useVoiceStatesForChannel(call.channelId).some((state) => !!state.self_video);
  const status = voiceStatus(call, video);
  const restriction = !call.canHear ? t("btxSdB") : !call.stageId && !call.canSpeak ? t("etJjgW") : null;
  return <div className="voiceConnectionRow">
    <div className="voicePanelSummary" onContextMenu={channel ? event => openContextMenu(event, close =>
      <PanelMenu channelId={channel.id} canPop={!!canPop && !popped} close={close} />) : undefined}>
      <VoiceConnection call={call} status={status} />
      <Tooltip text={name}>
        <button type="button" className="voicePanelLocation wc-focus-ring" disabled={!channel} aria-label={`${t("4I3pwW")}: ${name} (${status})`}
          onClick={() => {
            if (!switchToOpenChannelTab(call.channelId)) navigate(channelPath(channel?.guild_id ?? null, call.channelId));
          }}>
          <VoiceNormalIcon size="xs" />
          <span className="voicePanelName">{name}</span>
        </button>
      </Tooltip>
    </div>
    {restriction && <Tooltip text={restriction}>
      <span className="voicePanelRestriction" role="img" aria-label={restriction}>
        {call.canHear ? <MicrophoneSlashIcon size="xs" /> : <HeadphonesSlashIcon size="xs" />}
      </span>
    </Tooltip>}
    {call.phase === "connected" && call.canSpeak && call.canHear && (pushToTalk || call.requiresPTT) &&
      <TalkControl blocked={!pushToTalk} />}
    <DisconnectControl call={call} sidebar />
  </div>;
}
