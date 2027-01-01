import { useEffect, type RefObject } from "react";
import { AnchoredLayer, Text, useEscapeLayer } from "@/components/common";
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

function StreamTip({ target, onClose }: { target: RefObject<HTMLElement | null>; onClose(): void }) {
  useEscapeLayer(onClose);
  return <AnchoredLayer target={target} position="top" spacing={12}>
    {() => <div className="trialTip" role="status">
      <img src={proxied(streamArt)} alt="" />
      <button type="button" className="trialTipClose wc-focus-ring" aria-label={t("cpT0Cq")} onClick={onClose}><XSmallIcon size="xs" color="white" /></button>
      <div>
        <Text variant="body-sm/medium">{tx("ruvD7i")}</Text>
        <Text variant="body-sm/medium" className="trialTipNitro"><NitroWheelIcon size="xs" aria-hidden />{t("BMw+7I")}</Text>
      </div>
    </div>}
  </AnchoredLayer>;
}

function EmojiTip({ target, onClose }: { target: RefObject<HTMLElement | null>; onClose(): void }) {
  useEscapeLayer(onClose);
  return <AnchoredLayer target={target} position="top" spacing={12}>
    {() => <div className="trialTipEmoji" role="status"><Text variant="body-sm/normal">{tx("/7R4q4")}</Text></div>}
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
  const Tip = emoji ? EmojiTip : StreamTip;
  return shown && <Tip target={target} onClose={dismiss} />;
}
