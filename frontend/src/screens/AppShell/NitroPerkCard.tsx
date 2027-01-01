import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Button, Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser } from "@/stores/user";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import "./nitroPerkCard.css";

export interface NitroPerk {
  id: string;
  title: string;
  description?: ReactNode;
  caption?: ReactNode;
  pill?: string;
  art?: string;
  artClass?: string;
  background?: string;
  progress?: number;
  footer?: ReactNode;
  cta?: string;
  action?: () => void;
  subscriptionRequired?: boolean;
}

export const useLightTheme = () => useSyncExternalStore(subscribeAppearance, getEffectiveTheme) === "light";

export function useNitroCredits() {
  const state = useCurrentUser()?.premium_state as { premium_source?: number } | undefined;
  return state?.premium_source === 2;
}

function CallToAction({ perk, locked, light }: { perk: NitroPerk; locked: boolean; light: boolean }) {
  if (locked) return <Button variant="expressive" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("sEAnVH")}</Button>;
  return <Button variant={!perk.background && light ? "brand" : "overlay-primary"} onClick={perk.action}>{perk.cta}</Button>;
}

export function NitroPerkCard({ perk, className, glowing = false }: { perk: NitroPerk; className?: string; glowing?: boolean }) {
  const light = useLightTheme();
  const credits = useNitroCredits();
  const locked = !!perk.subscriptionRequired && credits;
  const style: CSSProperties | undefined = perk.background ? { backgroundImage: `url(${JSON.stringify(proxied(perk.background))})` } : undefined;
  const { progress } = perk;
  return <article id={perk.id} tabIndex={0} className={cx("np-container", "wc-focus-ring", !!perk.background && "np-hasBackground", className)}
    data-glowing={glowing || undefined}>
    <div className={cx("np-card", !!perk.background && light && "theme-dark")} style={style}>
      {perk.pill && <Text variant="body-xs/semibold" color="badge-expressive-text" className="np-pill">{perk.pill}</Text>}
      <div className="np-art">{perk.art && <img alt="" loading="lazy" draggable={false} src={proxied(perk.art)} className={perk.artClass} />}</div>
      <div className="np-content">
        <div className="np-blur" aria-hidden />
        <div className="np-text">
          {locked && <div className="np-required"><NitroWheelIcon size="sm" color="var(--icon-muted)" />
            <Text variant="body-sm/normal" color="text-muted">{t("lHYDUu")}</Text></div>}
          {perk.caption && <div className="np-caption">{typeof perk.caption === "string" ?
            <Text variant="body-sm/normal" color="text-muted">{perk.caption}</Text> : perk.caption}</div>}
          <Text tag="h3" variant="heading-lg/semibold" color="text-strong">{perk.title}</Text>
          {perk.description && <Text variant="body-sm/normal" className="np-description">{perk.description}</Text>}
          {progress != null && <div className="np-progress" role="progressbar" aria-label={perk.title} aria-valuetext={t("2L/ygS", { percent: Math.round(progress * 100) })} aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}><div style={{ width: `${progress * 100}%` }} /></div>}
          {perk.footer && <div className="np-footer">{perk.footer}</div>}
          {(locked || perk.cta) && <div className="np-ctaSpace" />}
        </div>
        {(locked || perk.cta) && <div className="np-cta"><CallToAction perk={perk} locked={locked} light={light} /></div>}
      </div>
    </div>
  </article>;
}
