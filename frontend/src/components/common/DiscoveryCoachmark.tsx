import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { usePart } from "@/extensions/Part";
import { usePhone } from "@/platform/phone";
import { XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { Heading, Text } from "./Text";
import { AnchoredLayer, useEscapeLayer } from "./layer/Layer";
import { useModalOpen } from "./Modal";
import "./discoveryCoachmark.css";

interface DiscoveryCoachmarkProps {
  shown: boolean;
  target: RefObject<HTMLElement | null>;
  align?: "start" | "center" | "end";
  badge?: ReactNode;
  position?: "right" | "left" | "top" | "bottom";
  title: ReactNode;
  body: ReactNode;
  graphic?: ReactNode;
  graphicSize?: "md" | "lg";
  gradient?: "purple" | "blue" | "green" | "pink" | "nitro-pink" | "nitro-green";
  actions?: ReactNode;
  dismissOnScroll?: boolean;
  onRender?: () => void;
  onClose: () => void;
}

function useTargetVisible(target: RefObject<HTMLElement | null>, enabled: boolean) {
  const [visible, setVisible] = useState(true);
  useLayoutEffect(() => {
    const element = target.current;
    if (!enabled || !element || !globalThis.ResizeObserver || !globalThis.IntersectionObserver) return;
    const update = () => setVisible(element.checkVisibility?.() ?? true);
    update();
    const observers = [new ResizeObserver(update), new IntersectionObserver(update)];
    for (const observer of observers) observer.observe(element);
    return () => {
      for (const observer of observers) observer.disconnect();
      setVisible(true);
    };
  }, [target, enabled]);
  return visible;
}

export function DiscoveryCoachmark({ target, align = "start", position = "right", badge, title, body, graphic, graphicSize = "md", gradient, actions, dismissOnScroll = false, onRender, onClose, ...props }: DiscoveryCoachmarkProps) {
  const phone = usePhone(), allowed = usePart("tips");
  const visible = useTargetVisible(target, props.shown);
  const covered = useModalOpen() && !target.current?.closest('[aria-modal="true"]');
  const shown = props.shown && visible && allowed && !covered;
  const layer = useRef<HTMLDivElement>(null);
  const id = useId();
  useEscapeLayer(onClose, shown);
  useEffect(() => { if (shown) onRender?.(); }, [shown, onRender]);
  useEffect(() => {
    if (!shown || !dismissOnScroll) return;
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !layer.current?.contains(event.target)) onClose(); };
    window.addEventListener("scroll", scroll, true);
    return () => window.removeEventListener("scroll", scroll, true);
  }, [shown, dismissOnScroll, onClose]);
  if (!shown) return null;
  const style = gradient ? { "--discovery-gradient-start": `var(--expressive-gradient-${gradient}-start)`, "--discovery-gradient-end": `var(--expressive-gradient-${gradient}-end)` } as CSSProperties : undefined;
  return <AnchoredLayer target={target} layerRef={layer} position={position} align={align} spacing={14} nudgeIntoViewport={phone || align !== "start"}>
    {(state) => <div className={`popoutAnimator popout-translate popout-${state.position}`}>
      <div className={`discoveryCoachmark${gradient ? " discoveryCoachmarkGradient" : ""}`} data-align={align} style={style} role="dialog" aria-labelledby={`${id}-title`}>
        <button type="button" className="discoveryCoachmarkClose" aria-label={t("cpT0Cq")} onClick={onClose}><XSmallIcon size="sm" color="currentColor" /></button>
        {graphic && <div className={`discoveryCoachmarkGraphic discoveryCoachmarkGraphic-${graphicSize}`}>{graphic}</div>}
        <div className="discoveryCoachmarkHeader">{badge && <span className="discoveryCoachmarkBadge">{badge}</span>}<Heading level={3} variant="heading-sm/semibold" id={`${id}-title`}>{title}</Heading><Text variant="body-sm/normal" color="text-subtle">{body}</Text></div>
        {actions && <div className="discoveryCoachmarkActions">{actions}</div>}
        <svg className={`discoveryCoachmarkCaret discoveryCoachmarkCaret-${state.position}`} width="22" height="14" viewBox="0 0 22 14" fill="none" aria-hidden>
          <path className="discoveryCoachmarkCaretFill" d="M14.0535 9.39127C12.4557 11.2796 9.54425 11.2796 7.94646 9.39127L1 1Q0 0 1 0L21 0Q22 0 21 1L14.0535 9.39127Z" />
          <path className="discoveryCoachmarkCaretGradient" d="M14.0535 9.39127C12.4557 11.2796 9.54425 11.2796 7.94646 9.39127L1 1Q0 0 1 0L21 0Q22 0 21 1L14.0535 9.39127Z" />
          <mask id={`${id}-mask`} style={{ maskType: "alpha" }} maskUnits="userSpaceOnUse" x="0" y="0" width="22" height="11"><path fill="currentColor" d="M14.0535 9.39126C12.4557 11.2796 9.54425 11.2796 7.94646 9.39126L1 1Q0 0 1 0L21 0Q22 0 21 1L14.0535 9.39126Z" /></mask>
          <g mask={`url(#${id}-mask)`}><path className="discoveryCoachmarkCaretStroke" d="M13.6572 9.13184C12.2604 10.761 9.73957 10.761 8.34277 9.13184L1.0869141 0.5Q0.0869141 -0.5 1.0869141 -0.5L20.9131 -0.5Q21.9131 -0.5 20.9131 0.5L13.6572 9.13184Z" /></g>
        </svg>
      </div>
    </div>}
  </AnchoredLayer>;
}
