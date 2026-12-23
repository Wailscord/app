import { useContext, useState } from "react";
import { ConfirmModal } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon } from "@/icons";
import { getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { resetCameraVisibility } from "@/stores/participantVideo";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { RowQuery } from "../settings/search";
import { ButtonSetting, Category, ControlItem, ToggleSetting } from "../settings/ui";
import { leaveVoice } from "./liveVoice";
import { useAudio } from "./media";
import { setStreamInfo, useStreamInfo } from "./streamInfoSettings";

function OverlaySetting() {
  const [expanded, setExpanded] = useState(false);
  const enabled = useStreamInfo(s => s.enabled);
  const searching = !!useContext(RowQuery);
  const Chevron = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const title = t(expanded ? "/B4I8H" : "BTlsWH");
  return <>
    {!searching && <ControlItem title={title} aria-expanded={expanded} aria-label={title} trailing={<Chevron size="sm" />}
      description={expanded ? null : t("la1Ys4")} onClick={() => setExpanded(!expanded)} />}
    {(expanded || searching) && <ToggleSetting title={t("0CEP6e")} subtitle={t("kBXuW+")} value={enabled} onChange={setStreamInfo} />}
  </>;
}

function ResetVoice() {
  const account = useUserStore(s => s.currentUserId);
  const session = useUserStore(s => s.authSession);
  const voice = useVoiceSessionId();
  const [confirm, setConfirm] = useState<{ account: string; session: typeof session; voice: typeof voice }>();
  const close = () => setConfirm(undefined);
  if (confirm && (confirm.account !== account || confirm.session !== session || confirm.voice !== voice)) close();
  function reset() {
    if (!confirm || getCurrentUserId() !== confirm.account || useUserStore.getState().authSession !== confirm.session ||
      getVoiceSessionId() !== confirm.voice) return;
    leaveVoice();
    try {
      resetCameraVisibility(confirm.account);
      useAudio.persist.clearStorage();
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      showToast(t("4P+Xgt"), { kind: "error" });
      return;
    }
    window.location.reload();
  }
  return <>
    <ButtonSetting title={t("SXfv1v")} subtitle={t("buA5/q")} label={t("yBZMsQ")} variant="critical-secondary"
      disabled={!account} onClick={() => { if (account) setConfirm({ account, session, voice }); }} />
    {confirm && <ConfirmModal title={t("4iKQ/3")} confirmText={t("BddRzS")} onConfirm={reset} onClose={close}>
      Wailscord will leave your call and reload. This resets your devices, local mute and volume settings, Push to Talk and hidden cameras. Your saved volume and mute choices for other people won’t change.
    </ConfirmModal>}
  </>;
}

export function VoiceAdvanced() {
  const developer = useUserSetting(isDeveloperMode);
  return <Category title={t("UDAU9K")} id="voice-advanced">
    {developer && <OverlaySetting />}
    <ResetVoice />
  </Category>;
}
