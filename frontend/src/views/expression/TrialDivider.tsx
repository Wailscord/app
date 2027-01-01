import { useEffect, useRef, useState } from "react";
import { Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { NitroWheelIcon } from "@/icons";
import { t } from "@/i18n";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useLottie } from "@/views/party/lottie";
import { settingError } from "@/views/settings/prefs";
import { chunkLottie } from "./chunkLottie";
import "./trialDivider.css";

const unlock = async () => ({ default: JSON.parse(await chunkLottie("c9dc1e57626379d0")) as unknown });
const idle = () => undefined;

function UnlockArt({ onEnd }: { onEnd(): void }) {
  return <div className="trialUnlock" aria-hidden ref={useLottie(unlock, undefined, idle, onEnd)} />;
}

export function TrialDivider() {
  const shown = useDiscoveryContent(DiscoveryContent.TRIAL_NUX_EMOJI_PICKER);
  const reduced = useReducedMotion();
  const first = useRef(false);
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => { first.current = true; });
    return () => clearTimeout(timer);
  }, [shown]);
  useEffect(() => () => {
    if (first.current) void dismissDiscoveryContent(DiscoveryContent.TRIAL_NUX_EMOJI_PICKER).catch(settingError);
  }, []);
  const animated = shown && !reduced;
  return <div className="trialDivider" data-animated={animated}>
    <div className="trialDividerGlow" />
    <div className="trialDividerLine">
      {animated && !played && <UnlockArt onEnd={() => setPlayed(true)} />}
      <span className="trialDividerPill">
        <NitroWheelIcon size="xs" color="var(--white)" />
        <Text tag="span" variant="body-xs/medium" color="text-overlay-light" lineClamp={1}>{t("BMw+7I")}</Text>
      </span>
    </div>
  </div>;
}
