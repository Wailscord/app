import { useEffect, useRef, useState } from "react";
import { AnchoredLayer, Button, Heading, Text, TextBadge, Tooltip, useClickOutside, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { NitroWheelIcon, SuperReactionIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { canSuperReact } from "@/stores/actions/reactions";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { useNitroOffer } from "@/views/nitroSubscription/offers";
import { settingError } from "@/views/settings/prefs";
import "./superReaction.css";

const education = DiscoveryContent.SUPER_REACTION_TOGGLE_EDUCATION_DESKTOP;
const hero = "https://cdn.discordapp.com/assets/22_211_SuperReactions_GTM_Hero_v09.mp4";

function OfferCaret() {
  return <svg className="superReactionCaret" width={22} height={14} viewBox="0 0 22 14" fill="none" aria-hidden>
    <path fill="var(--background-surface-high)" d="M14.05 9.39a4 4 0 0 1-6.1 0L1 1Q0 0 1 0h20q1 0 0 1z" />
    <path stroke="var(--border-subtle)" d="M1 1l6.95 8.39a4 4 0 0 0 6.1 0L21 1" />
  </svg>;
}

function SuperReactionOffer({ dismiss, buy }: { dismiss(): void; buy(): void }) {
  const offer = useNitroOffer();
  const reduce = useReducedMotion();
  const [failed, setFailed] = useState(false);
  return <section role="dialog" className="superReactionOffer" aria-label={t("N4SCJ0")}>
    <Button className="superReactionClose" variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={dismiss} />
    {!failed && <video src={proxied(hero)} width={232} height={131} autoPlay={!reduce} muted loop playsInline preload="metadata" aria-hidden onError={() => setFailed(true)} />}
    <div className="superReactionCopy">
      {(offer.trial || offer.discount) && <TextBadge expressive>{t("IBYG5U")}</TextBadge>}
      <Heading variant="heading-sm/semibold">{t("N4SCJ0")}</Heading>
      <Text variant="body-sm/normal" color="text-subtle">{t("eikz43")}</Text>
    </div>
    <div className="superReactionAction"><NitroButton fullWidth onClick={buy}>{t("sEAnVH")}</NitroButton></div>
    <OfferCaret />
  </section>;
}

export function SuperReactionToggle({ burst, toggle, onClose }: { burst: boolean; toggle(): void; onClose(): void }) {
  const premium = canSuperReact(useCurrentUser());
  const educate = useDiscoveryContent(education, premium);
  const [hint, setHint] = useState(false);
  const [preview, setPreview] = useState(false);
  const reduce = useReducedMotion();
  const target = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const dismiss = () => setPreview(false);
  useClickOutside([target, layer], dismiss, preview);
  useEscapeLayer(() => { dismiss(); target.current?.focus(); }, preview);
  useEffect(() => {
    if (!educate) return;
    const timer = setTimeout(() => {
      setHint(true);
      void dismissDiscoveryContent(education).catch(settingError);
    }, 200);
    return () => clearTimeout(timer);
  }, [educate]);
  const label = t(hint ? "Osi/uy" : burst ? "5cRA/b" : "buV4av");
  const pressed = burst || preview;
  return <>
    <Tooltip forceOpen={hint} shouldShow={!preview} text={<div className="superReactionHint">
      <NitroWheelIcon size="sm" /><div>{hint && <strong>{t("ORK94p")}</strong>}{label}</div>
    </div>}>
      <button type="button" className="superReactionToggle wc-focus-ring" data-reduced-motion={reduce} aria-label={label} aria-pressed={pressed} ref={target}
        onClick={() => { setHint(false); if (premium) toggle(); else setPreview(!preview); }}>
        <SuperReactionIcon size="custom" width={20} height={20} />
      </button>
    </Tooltip>
    {preview && <AnchoredLayer target={target} layerRef={layer} position="bottom" spacing={14}>
      {(state) => <div className={`popoutAnimator popout-translate popout-${state.position}`} data-side={state.position}>
        <SuperReactionOffer dismiss={dismiss} buy={() => { onClose(); openNitroPurchase(); }} />
      </div>}
    </AnchoredLayer>}
  </>;
}
