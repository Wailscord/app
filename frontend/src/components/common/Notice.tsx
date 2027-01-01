import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { t } from "@/i18n";
import { CircleErrorIcon, CircleInformationIcon, WarningIcon, XSmallIcon, type IconProps } from "@/icons";
import { contentLink } from "@/markdown/links";
import { useExperimentBucket } from "@/stores/experiments";
import { Button } from "./Button";
import { FEEDBACK_LABELS } from "./InlineNotice";
import "./notice.css";

type Kind = "critical" | "warning" | "info" | "connected" | "nitro";
interface Link { text: string; href: string }
interface Action { text: string; onClick(): void; disabled?: boolean }

export interface NoticeProps {
  kind: Kind;
  color?: string;
  message: ReactNode;
  icon?: ComponentType<IconProps>;
  link?: Link;
  action?: Action;
  secondary?: Action;
  legacyLink?: Link;
  onDismiss?(): void;
}

const colors: Record<Kind, string> = { critical: "Danger", warning: "Warning", info: "Default", connected: "Default", nitro: "PremiumTier2" };
const icons = { critical: CircleErrorIcon, warning: WarningIcon, info: CircleInformationIcon, connected: undefined, nitro: undefined };

function LegacyNotice({ kind, color = colors[kind], message, icon: Icon, link, action, secondary, legacyLink, onDismiss }: NoticeProps) {
  const button = legacyLink ?? (action ? undefined : link);
  return <div role="status" className={`notice_notice notice_color${color}${kind === "nitro" ? " notice_colorPremium" : ""}`}>
    {kind === "nitro" && Icon && <Icon size="md" className="noticeIcon" />}
    {message}
    {link && button !== link && <> <a className="noticeInlineLink wc-focus-ring" {...contentLink(link.href)}>{link.text}</a></>}
    {action && <button className="notice_button wc-focus-ring" disabled={action.disabled} onClick={action.onClick}>{action.text}</button>}
    {secondary && <button className="notice_button notice_buttonMinor wc-focus-ring" disabled={secondary.disabled} onClick={secondary.onClick}>{secondary.text}</button>}
    {button && <a className="notice_button wc-focus-ring" {...contentLink(button.href)}>{button.text}</a>}
    {onDismiss && <button className="notice_closeButton wc-focus-ring" aria-label={t("WAI6xu")} onClick={onDismiss}><XSmallIcon size="sm" className="notice_closeIcon" /></button>}
  </div>;
}

function BannerNotice({ kind, message, icon, link, action, secondary, onDismiss, expressive }: NoticeProps & { expressive: boolean }) {
  const [closing, setClosing] = useState(false);
  const Icon = icon ?? icons[kind];
  useEffect(() => {
    if (!closing || !onDismiss) return;
    const timeout = setTimeout(onDismiss, 600);
    return () => clearTimeout(timeout);
  }, [closing, onDismiss]);
  return <div className="noticeBannerMotion" data-closing={closing} onTransitionEnd={(e) => {
    if (closing && e.target === e.currentTarget && e.propertyName === "grid-template-rows") onDismiss?.();
  }}>
    <div><div className={`noticeBanner noticeBanner-${kind}${kind === "nitro" ? "" : " theme-dark"} body-sm/normal`} role="status" aria-live={kind === "critical" ? "assertive" : "polite"}>
      <div className="noticeBannerText">
        {Icon && (kind === "connected" || kind === "nitro" ? <Icon size="sm" aria-hidden /> : <Icon size="sm" role="img" aria-label={t(FEEDBACK_LABELS[kind])} />)}
        <span>{message}{link && <> <a className="noticeInlineLink wc-focus-ring" {...contentLink(link.href)}>{link.text}</a></>}</span>
      </div>
      {(action || secondary) && <div className="noticeBannerActions">
        {secondary && <Button variant="overlay-secondary" size="small" disabled={secondary.disabled} onClick={secondary.onClick}>{secondary.text}</Button>}
        {action && <Button variant={expressive ? "expressive" : "overlay-primary"} expressiveIdle="settle" size="small" disabled={action.disabled} onClick={action.onClick}>{action.text}</Button>}
      </div>}
      {onDismiss && <Button className="noticeBannerClose" variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={() => setClosing(true)} />}
    </div></div>
  </div>;
}

export function Notice(props: NoticeProps) {
  const status = useExperimentBucket("2026-11-mana-global-banner"), promotion = useExperimentBucket("2026-12-mana-global-banner-promotion");
  const modern = props.kind === "nitro" ? promotion === 1 || promotion === 2 : status === 1;
  return modern ? <BannerNotice {...props} expressive={props.kind === "nitro" && promotion === 2} /> : <LegacyNotice {...props} />;
}
