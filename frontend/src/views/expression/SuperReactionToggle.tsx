import { useEffect, useRef, useState } from "react";
import { AnchoredLayer, Button, Heading, Text, Tooltip, useClickOutside, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx } from "@/i18n";
import { NitroWheelIcon, SuperReactionIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { canSuperReact } from "@/stores/actions/reactions";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { navigate } from "@/router";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroButton, NitroOfferBanner } from "@/views/nitroSubscription/NitroOffer";
import { settingError } from "@/views/settings/prefs";
import "./superReaction.css";

const education = DiscoveryContent.SUPER_REACTION_TOGGLE_EDUCATION_DESKTOP;
const hero = "https://cdn.discordapp.com/assets/22_211_SuperReactions_GTM_Hero_v09.mp4";

export function SuperReactionToggle({ burst, toggle, onClose }: { burst: boolean; toggle(): void; onClose(): void }) {
  const premium = canSuperReact(useCurrentUser());
  const educate = useDiscoveryContent(education, premium);
  const [hint, setHint] = useState(false);
  const [preview, setPreview] = useState(false);
  const [failed, setFailed] = useState(false);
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
    {preview && <AnchoredLayer target={target} layerRef={layer} position="bottom" spacing={8}>
      {() => <section role="dialog" className="superReactionOffer" aria-label={t("N4SCJ0")}>
        <Button className="superReactionClose" variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={dismiss} />
        {!reduce && !failed && <video src={proxied(hero)} autoPlay muted loop playsInline aria-hidden onError={() => setFailed(true)} />}
        <Heading variant="heading-md/semibold">{t("N4SCJ0")}</Heading>
        <Text variant="body-sm/normal" color="text-subtle">{t("eikz43")}</Text>
        <NitroOfferBanner>{tx("poib9C", { planName: t("lG6a5x"), $link: (label, key) => <button key={key} type="button" onClick={() => { onClose(); navigate("/store"); }}>{label}</button> })}</NitroOfferBanner>
        <NitroButton fullWidth onClick={() => { onClose(); openNitroPurchase(); }}>{t("sEAnVH")}</NitroButton>
      </section>}
    </AnchoredLayer>}
  </>;
}
