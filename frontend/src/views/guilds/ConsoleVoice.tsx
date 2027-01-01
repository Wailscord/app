import { useEffect } from "react";
import { Button, Modal, Text, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { PhoneHangUpIcon, PlaystationNeutralIcon, VoiceNormalIcon, XboxNeutralIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { openConnectionAuthorization } from "@/stores/actions/connections";
import { useChannel } from "@/stores/channel";
import { consoleVoiceState, disconnectConsole, dismissConsoleNotice, remoteConsole, setRemoteAudio, useConsole, type ConsoleNotice } from "@/stores/gameConsole";
import { useVoiceStateStore } from "@/stores/voiceState";
import { forgetVoiceReconnect } from "@/stores/voiceReconnect";
import { useAudio } from "@/views/audio/media";
import { useCallName } from "@/views/audio/ScreenShare";
import { report } from "@/views/menus/notifications";
import { openModal } from "@/views/menus/shared";
import "./consoleVoice.css";

function copyAudio() {
  const voice = consoleVoiceState();
  if (!voice) return;
  const { self_mute: muted, self_deaf: deafened } = voice;
  const audio = useAudio.getState();
  if (audio.deafened === deafened && (deafened || audio.muted === muted)) return;
  useAudio.setState({ deafened, muted: deafened ? audio.muted : muted });
}

function useRemoteAudio(remote: string | undefined) {
  useEffect(() => {
    if (!remote) return;
    let rollback: ReturnType<typeof setTimeout> | undefined;
    forgetVoiceReconnect();
    copyAudio();
    const audio = useAudio.subscribe(({ muted, deafened }, before) => {
      const voice = consoleVoiceState(), mute = muted || deafened;
      if (!voice || muted === before.muted && deafened === before.deafened || voice.self_mute === mute && voice.self_deaf === deafened) return;
      clearTimeout(rollback);
      rollback = setTimeout(copyAudio, 3000);
      setRemoteAudio(mute, deafened).catch((error: unknown) => console.error("[console] audio failed", error));
    });
    let last = consoleVoiceState();
    const voice = useVoiceStateStore.subscribe(() => {
      const next = consoleVoiceState();
      if (!next || next === last) return;
      last = next;
      clearTimeout(rollback);
      copyAudio();
    });
    return () => { clearTimeout(rollback); audio(); voice(); };
  }, [remote]);
}

function NoticeDialog({ notice, close }: { notice: ConsoleNotice; close(): void }) {
  const { title, body, code, reconnect } = notice;
  return <Modal size="small" title={title} subtitle={<>
    {body}
    {code && <Text className="consoleAlertCode" variant="body-sm/normal" color="text-muted">
      {tx("1Bi9Cf", { supportURL: "https://support.discord.com/hc/requests/new", errorCode: code })}</Text>}
  </>} onClose={close} footer={<Button autoFocus onClick={() => {
    close();
    if (reconnect) report(openConnectionAuthorization(reconnect));
  }}>{t("BddRzS")}</Button>} />;
}

function useNotices() {
  const notice = useConsole((state) => state.notice);
  useEffect(() => {
    if (!notice) return;
    dismissConsoleNotice();
    openModal((close) => <NoticeDialog notice={notice} close={close} />);
  }, [notice]);
}

function CallRow({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId), name = useCallName(channel);
  const disconnect = t("6vrfgt");
  return <div className="voicePanel">
    <div className="voiceConnectionRow">
      <div className="voicePanelSummary">
        <Text className="voiceConnectionStatus" variant="body-sm/medium" color="text-feedback-positive">{t("daXg45")}</Text>
        <button type="button" className="voicePanelLocation wc-focus-ring" disabled={!channel} title={name}
          onClick={() => navigate(channelPath(channel?.guild_id ?? null, channelId))}>
          <VoiceNormalIcon size="xs" /><span className="voicePanelName body-xs/medium">{name}</span>
        </button>
      </div>
      <Tooltip text={disconnect}>
        <button type="button" className="pbtn_button pbtn_enabled voiceDisconnect wc-focus-ring" aria-label={disconnect} onClick={() => report(disconnectConsole())}>
          <PhoneHangUpIcon size="refresh_sm" />
        </button>
      </Tooltip>
    </div>
  </div>;
}

export function ConsoleVoice() {
  const awaiting = useConsole((state) => state.awaiting), remote = useConsole((state) => state.remote);
  useConsole((state) => state.v);
  const channelId = useVoiceStateStore(() => consoleVoiceState(remote)?.channel_id);
  useRemoteAudio(remote);
  useNotices();
  const platform = remote ? remoteConsole() : awaiting?.type;
  if (!platform || remote && !channelId) return null;
  const xbox = platform === "xbox", Icon = xbox ? XboxNeutralIcon : PlaystationNeutralIcon;
  const label = remote ? tx(xbox ? "ynEs/Y" : "TZ17Bg") : t(xbox ? "UjA4HX" : "QCw1oW");
  return <>
    <div className="consoleBar" data-connected={!!remote} role="status">
      <Icon size="xs" color="currentColor" /><Text variant="body-xs/medium" color={remote ? "text-overlay-light" : "text-strong"}>{label}</Text>
    </div>
    {remote && channelId && <CallRow channelId={channelId} />}
  </>;
}
