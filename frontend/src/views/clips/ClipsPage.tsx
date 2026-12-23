import { useState } from "react";
import { Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";
import { helpLink } from "@/views/settings/DataUsage";
import { useSettingsNavigation } from "@/views/settings/navigation";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { ButtonSetting, Card, Category, NavigatorSetting, Panel, ToggleSetting } from "@/views/settings/ui";
import { saveClip, stopClipping, useClipCapture, type ClipSource } from "./capture";
import { ClipKeybind, ClipQuality, ClipStorage } from "./ClipCaptureSettings";
import { ClipConsent, useCaptureDisclosure } from "./ClipControl";
import { ClipGallery } from "./ClipGallery";
import { useAutoClips } from "./clipSettings";
import { useClipLibrary } from "./library";

function CaptureSettings() {
  const { source, phase } = useClipCapture();
  const [confirm, setConfirm] = useState<ClipSource>();
  const disclosure = useCaptureDisclosure();
  return <Card>
    <ToggleSetting title={t(refreshed("h8rgrK", "RAEiLO"))} subtitle={source ? disclosure : t("4Qw3NO")}
      value={phase !== "off"} onChange={(on) => { if (!on) stopClipping(); else setConfirm(source); }} disabled={!source} />
    {phase !== "off" && <ButtonSetting title={t("s52pju")} label={t(phase === "saving" ? "NBMK9m" : "s52pju")}
      disabled={phase !== "recording"} onClick={() => { void saveClip(); }} />}
    <ClipKeybind />
    {confirm && confirm === source && <ClipConsent source={confirm} close={() => setConfirm(undefined)} />}
  </Card>;
}

export function ClipsPage() {
  const library = useClipLibrary();
  const { available, loading, error, reload } = library;
  const hidden = useStreamerMode(hidePersonalInformation);
  const auto = useAutoClips();
  const { navigate } = useSettingsNavigation();
  return <Panel>
    {available && <Category id="clip-capture" title={t("rWKv+e")}
      subtitle={tx(auto ? "6C94PY" : "dh7g+S", { $link: helpLink, learnMoreLink: "16861982215703" })}><CaptureSettings /></Category>}
    {available && <ClipQuality />}
    {available && <ClipStorage owner={library.owner} />}
    <Category id="clip-gallery" title={t(auto ? "5pE8FG" : "U+rQfW")}>
      {hidden ? <Text>{t("q9K7jp")}</Text> : loading ? <Text role="status">{t("MKDeyL")}</Text> : error ?
        <ButtonSetting title={t("iufib1")} label={t("w3ND8L")} onClick={reload} /> : <ClipGallery library={library} />}
    </Category>
    <Category id="clip-privacy" title={t("rPREPG")}>
      <NavigatorSetting title={t(refreshed("OAuOHD", "y1q1RR"))} subtitle={t(auto ? "ArBuEu" : "kyo3dJ")} onClick={() => navigate("data-privacy", "data-usage")} />
    </Category>
  </Panel>;
}
