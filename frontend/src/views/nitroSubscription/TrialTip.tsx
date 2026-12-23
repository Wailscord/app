import { useEffect, type ReactNode, type RefObject } from "react";
import { AnchoredLayer, Button, Text, useEscapeLayer } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { settingError } from "@/views/settings/prefs";
import "./trialTip.css";

const streamArt = "https://cdn.discordapp.com/assets/premium/roadblocks/hd_streaming.png";
type TipContent = typeof DiscoveryContent.TRIAL_NUX_EMOJI_BUTTON | typeof DiscoveryContent.TRIAL_NUX_STREAM_COACH_MARK;

function Tip({ target, image, children, onClose }: { target: RefObject<HTMLElement | null>; image?: string; children: ReactNode; onClose(): void }) {
  useEscapeLayer(onClose);
  return <AnchoredLayer target={target} position="top" spacing={12}>
    {() => <div className="trialTip" role="status">
      {image && <img src={proxied(image)} alt="" />}
      <Button variant="icon-only" size="tiny" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={onClose} />
      <div>
        <Text variant="body-sm/medium" color="currentColor">{children}</Text>
        <Text variant="body-sm/medium" color="currentColor" className="trialTipNitro"><NitroWheelIcon size="xs" aria-hidden />{t("BMw+7I")}</Text>
      </div>
    </div>}
  </AnchoredLayer>;
}

export function TrialTip({ target, content, enabled }: { target: RefObject<HTMLElement | null>; content: TipContent; enabled: boolean }) {
  const shown = useDiscoveryContent(content, onReverseTrial(useCurrentUser()) && enabled);
  const emoji = content === DiscoveryContent.TRIAL_NUX_EMOJI_BUTTON;
  const dismiss = () => void dismissDiscoveryContent(content).catch(settingError);
  useEffect(() => {
    const button = target.current;
    if (!shown || !button) return;
    const used = emoji ? "mouseleave" : "click";
    button.addEventListener(used, dismiss, { once: true });
    return () => button.removeEventListener(used, dismiss);
  }, [shown, emoji, target]);
  return shown && <Tip target={target} image={emoji ? undefined : streamArt} onClose={dismiss}>{tx(emoji ? "/7R4q4" : "ruvD7i")}</Tip>;
}
