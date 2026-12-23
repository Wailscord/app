import { useEffect, useState, type ComponentPropsWithRef } from "react";
import { ContextMenu, Popout, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ChevronLargeDownIcon, ChevronLargeUpIcon, ClipsIcon, SettingsIcon } from "@/icons";
import { useExperimentBucket } from "@/stores/experiments";
import { useProto } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";

const shown = new WeakSet<object>();

function ClipsButton({ included, warning, ...props }: ComponentPropsWithRef<"button"> & { included: boolean; warning?: object }) {
  const [notice, setNotice] = useState(false);
  const expanded = !!props["aria-expanded"];
  useEffect(() => {
    if (!warning || shown.has(warning)) return;
    shown.add(warning);
    if (!expanded) setNotice(true);
  }, [warning, expanded]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(false), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const Chevron = expanded ? ChevronLargeUpIcon : ChevronLargeDownIcon;
  const text = notice ? <div className="clipsNotice body-sm/medium">{t(included ? "j56Eyx" : "1PDyrY")}</div> : t("DJXW3G");
  return <Tooltip text={text} shouldShow={!expanded} forceOpen={notice} labelChild={false}>
    <button type="button" className="callClips body-xs/semibold wc-focus-ring" aria-haspopup="menu"
      aria-label={t(included ? "Q0dnKS" : "PaU7x6")} {...props} onMouseEnter={() => setNotice(false)}
      onClick={(event) => { setNotice(false); props.onClick?.(event); }}>
      <ClipsIcon size="xxs" />
      <span>{t("Q0dnKS")}{!included && <> · <span className="clipsExcluded">{t("l4qZrp")}</span></>}</span>
      <Chevron size="xxs" />
    </button>
  </Tooltip>;
}

function VoiceConsent({ warning }: { warning?: object }) {
  const [included, save] = useProto(["clips", "allowVoiceRecording"], false);
  const label = t("IxZyA+");
  return <Popout position="bottom" align="right" animation="none" renderPopout={({ closePopout }) =>
    <ContextMenu inline aria-label={label} onClose={closePopout} items={[{
      type: "checkbox", id: "clips-in-call-voice-recording", label, subtext: t("GjNXmw"),
      checked: included, action: () => save(!included),
    }, { type: "separator" }, { type: "item", id: "clips-in-call-settings", label: t("J1hsY2"), icon: SettingsIcon, action: () => openSettings("clips") }]} />}>
    <ClipsButton included={included} warning={warning} />
  </Popout>;
}

export function CallClips({ warning }: { warning?: object }) {
  if (useExperimentBucket("2026-09-autoclips") === 2) return <VoiceConsent warning={warning} />;
  return <Tooltip text={t("DJXW3G")}>
    <span className="callClips body-xs/semibold wc-focus-ring" tabIndex={0} role="status" aria-label={t("DJXW3G")}>
      <ClipsIcon size="xs" /><span>{t("pCMkDb")}</span>
    </span>
  </Tooltip>;
}
