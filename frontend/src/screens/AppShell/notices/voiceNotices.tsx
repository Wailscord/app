import { useState, type ReactNode } from "react";
import { Notice } from "@/components/common/Notice";
import { Button, Text } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon, SpotifyNeutralIcon, StageIcon, VoiceNormalIcon } from "@/icons";
import { goInHistory } from "@/router";
import { joinPreviewedGuild } from "@/stores/actions/lurking";
import { changeStageVoice, useStageAge } from "@/stores/actions/stage";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { readJSON, writeJSON } from "@/stores/core";
import { isJoinedGuild, isLurkingGuild, useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useRelationshipStore } from "@/stores/relationship";
import { useSpotifyPlayer } from "@/stores/spotifyPlayer";
import { getStage, idleStage, stageRole } from "@/stores/stage";
import { forgetVoiceReconnect, useVoiceReconnect } from "@/stores/voiceReconnect";
import { useVoiceStateStore } from "@/stores/voiceState";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { guardArticle, useVideoBlocked } from "@/views/audio/videoGuard";
import { restrictedPeers } from "@/views/audio/voicePeers";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { showJoinFailure } from "@/views/guilds/joinFailure";
import { openSettings } from "@/views/settings/store";
import { stageFailure } from "@/views/stage/stageFailure";
import { verifyAge } from "@/views/stage/StageControls";

function reminder(channelId: string) {
  const kinds = new Set(restrictedPeers(channelId).values());
  if (!kinds.size) return;
  return t(kinds.size > 1 ? "xlJRfv" : kinds.has("blocked") ? "WYad9Z" : "eHq2OF");
}

function SpeakInvitation({ channelId }: { channelId: string }) {
  const { restricted } = useStageAge();
  const [pending, setPending] = useState(false);
  useVoiceStateStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  function answer(action: "accept" | "decline") {
    const channel = getChannel(channelId);
    const stage = getStage(channelId) ?? (channel && idleStage(channel));
    const state = getLocalVoiceState(channel?.guild_id);
    if (!stage || !state) return;
    setPending(true);
    void changeStageVoice(stage, state, action).catch(stageFailure).finally(() => setPending(false));
  }
  const warning = reminder(channelId);
  return <Notice kind="connected" icon={StageIcon} message={warning ? `${t("Ul1RJQ")} ${warning}` : t("Ul1RJQ")}
    action={{ text: t("MpO0px"), disabled: pending, onClick: () => restricted ? verifyAge() : answer("accept") }}
    secondary={{ text: t("1YDv7a"), disabled: pending, onClick: () => answer("decline") }} onDismiss={() => answer("decline")} />;
}

function PreviewNotice({ guildId, name }: { guildId: string; name: string }) {
  const busy = useLurkingStore((s) => s.pending.has(guildId) || s.leaving.has(guildId));
  async function join() {
    const { generation } = useLurkingStore.getState();
    try {
      await joinPreviewedGuild(guildId);
      if (isJoinedGuild(guildId)) useLurkingStore.setState({ welcome: guildId });
    } catch (error) {
      if (generation !== useLurkingStore.getState().generation || error instanceof DOMException && error.name === "AbortError" || showJoinFailure(error)) return;
      showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
    }
  }
  return <div className="previewNotice theme-dark" role="status">
    <Button size="small" variant="overlay-secondary" icon={ArrowSmallLeftIcon} onClick={() => goInHistory(-1)}>{t("13/7kX")}</Button>
    <Text variant="body-sm/normal">{t("N/y2WE")}</Text>
    <Button size="small" variant="overlay-secondary" submitting={busy} onClick={() => void join()}>{t("uHN7ny", { guild: name })}</Button>
  </div>;
}

function reconnect(channelId: string) {
  const request = voiceJoinRequest(channelId);
  if (request) joinVoiceShortcut(request);
}

export function CallStatusNotice({ guildId, children }: { guildId: string | null; children: ReactNode }) {
  const invited = useVoiceStateStore(() => {
    const { call } = useLiveVoice.getState();
    const state = call?.stageId ? getLocalVoiceState(getChannel(call.channelId)?.guild_id) : undefined;
    return state && stageRole(state) === "invited" ? state.channel_id : undefined;
  });
  const guild = useGuild(guildId);
  const remote = useVoiceReconnect((s) => s.remote);
  if (invited) return <SpeakInvitation key={invited} channelId={invited} />;
  if (guild && isLurkingGuild(guild.id)) return <PreviewNotice guildId={guild.id} name={guild.name} />;
  if (remote) return <Notice key="remote" kind="warning" message={t("bOQ3jV")} onDismiss={forgetVoiceReconnect}
    action={{ text: t("vD60Pv"), onClick: () => reconnect(remote) }} />;
  return children;
}

export function SpotifyPausedNotice({ children }: { children: ReactNode }) {
  const { autoPaused, dismissedPause } = useSpotifyPlayer();
  if (!autoPaused || autoPaused <= dismissedPause) return children;
  return <Notice kind="critical" icon={SpotifyNeutralIcon} message={t("D8Cp76")} link={{ text: t("CiqAIU"), href: "https://support.discord.com/hc/articles/115002872212" }}
    action={{ text: t("NiTd0e"), onClick: () => openSettings("voice-video") }} onDismiss={() => useSpotifyPlayer.setState({ dismissedPause: autoPaused })} />;
}

export function LastCallNotice({ children }: { children: ReactNode }) {
  const last = useVoiceReconnect((s) => s.last);
  if (!last) return children;
  return <Notice key="last" kind="connected" icon={VoiceNormalIcon} message={t("jY2lUA")} onDismiss={forgetVoiceReconnect}
    action={{ text: t("vD60Pv"), onClick: () => reconnect(last) }} />;
}

const guardKey = "VideoGuardBanner";
export function VideoGuardNotice({ children }: { children: ReactNode }) {
  const blocked = useVideoBlocked();
  const inCall = useLiveVoice((s) => s.call != null);
  const [dismissed, setDismissed] = useState(() => readJSON(guardKey, false));
  if (!blocked || !inCall || dismissed) return children;
  return <Notice kind="info" color="Info" message={t("UoW002")}
    link={{ text: t("hvVgAZ"), href: guardArticle }}
    onDismiss={() => { writeJSON(guardKey, true); setDismissed(true); }} />;
}
