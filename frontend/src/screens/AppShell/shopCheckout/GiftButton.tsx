import { useEffect, useRef } from "react";
import { Button, Tooltip, type ButtonVariant } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { GiftIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useGiftIconAnimation } from "@/stores/marketing";
import { discordMediaURL } from "@/utils/externalURL";

function StillImage({ src, className }: { src: string; className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      const target = canvas.current, context = target?.getContext("2d");
      if (!target || !context) return;
      target.width = image.naturalWidth;
      target.height = image.naturalHeight;
      context.drawImage(image, 0, 0);
    };
    image.src = src;
    return () => { image.onload = null; };
  }, [src]);
  return <canvas ref={canvas} className={className} aria-hidden />;
}

export function GiftButton({ onClick, variant, productLabel, disabled, animate = true }: {
  onClick: () => void; variant?: ButtonVariant; productLabel?: string; disabled?: boolean; animate?: boolean;
}) {
  const reduced = useReducedMotion();
  const animation = proxied(discordMediaURL(useGiftIconAnimation()));
  const label = t("JCFN/y");
  return <div className="shop-gift">
    <Tooltip text={label} delay={250} labelChild={false}><Button icon={GiftIcon} variant={variant} disabled={disabled} onClick={onClick}
      aria-label={productLabel ? t("5UYoSr", { ctaLabel: label, productLabel }) : label} /></Tooltip>
    {animation && animate && (reduced ? <StillImage src={animation} className="shop-gift-trinket" /> :
      <img className="shop-gift-trinket" src={animation} alt="" />)}
  </div>;
}
