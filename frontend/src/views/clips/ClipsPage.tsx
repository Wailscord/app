import { useState } from "react";
import { Button, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { refreshed } from "@/stores/copyRefresh";
import { helpLink } from "@/views/settings/DataUsage";
import { useSettingsNavigation } from "@/views/settings/navigation";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { ButtonSetting, Card, Category, NavigatorSetting, Panel, RelatedSettings, ToggleSetting } from "@/views/settings/ui";
import { openGallery } from "./AccountClips";
import { saveClip, stopClipping, useClipCapture, type ClipSource } from "./capture";
import { ClipKeybind, ClipQuality, ClipStorage } from "./ClipCaptureSettings";
import { ClipConsent, useCaptureDisclosure } from "./ClipControl";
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
  const { available } = library;
  const hidden = useStreamerMode(hidePersonalInformation);
  const auto = useAutoClips();
  const { navigate } = useSettingsNavigation();
  return <Panel>
    {available && <Category id="clip-capture" title={t("rWKv+e")}
      subtitle={tx(auto ? "6C94PY" : "dh7g+S", { $link: helpLink, learnMoreLink: "16861982215703" })}><CaptureSettings /></Category>}
    {available && <ClipQuality />}
    {available && <ClipStorage owner={library.owner} />}
    <Category id="clip-gallery" title={t("5pE8FG")} decoration={<Button variant="secondary" disabled={!library.owner}
      onClick={() => library.owner && openGallery(library.owner)}>{t("5pE8FG")}</Button>}>
      {hidden ? <Text>{t("q9K7jp")}</Text> : library.error && <ButtonSetting title={t("iufib1")} label={t("w3ND8L")} onClick={library.reload} />}
    </Category>
    <RelatedSettings>
      <NavigatorSetting title={t(refreshed("OAuOHD", "y1q1RR"))} subtitle={t(auto ? "ArBuEu" : "kyo3dJ")} onClick={() => navigate("data-privacy", "data-usage")} />
    </RelatedSettings>
  </Panel>;
}
