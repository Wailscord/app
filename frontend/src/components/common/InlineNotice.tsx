import type { ReactNode } from "react";
import { CircleErrorIcon, CircleInformationIcon, WarningIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { Button } from "./Button";
import { Text } from "./Text";
import "./inlineNotice.css";

export type InlineNoticeType = "info" | "warning" | "critical";
export type InlineNoticeRole = "status" | "note" | "alert";

interface InlineNoticeProps {
  type?: InlineNoticeType;
  title?: ReactNode;
  action?: { text: string; disabled?: boolean; onClick(): void };
  trailing?: ReactNode;
  role?: InlineNoticeRole;
  hidden?: boolean;
  onDismiss?(): void;
  children: ReactNode;
}

export const FEEDBACK_LABELS = { critical: "uKMqrF", warning: "7vL/d/", info: "BReS7U" } as const;
const icons = { info: CircleInformationIcon, warning: WarningIcon, critical: CircleErrorIcon };

export function InlineNotice({ type = "info", title, action, trailing, role = type === "warning" ? "status" : "note", hidden = false, onDismiss, children }: InlineNoticeProps) {
  const Icon = icons[type];
  return <div className="inlineNotice" role={role} data-hidden={hidden || undefined}><div className="inlineNoticeClip">
    <div className="inlineNoticeBody" data-type={type}>
      <div className="inlineNoticeCopy">
        <Icon size="xs" color={`var(--icon-feedback-${type})`} role="img" aria-label={t(FEEDBACK_LABELS[type])} />
        <div className="inlineNoticeText">
          {title != null && <Text variant="body-sm/semibold" color="text-strong">{title}</Text>}
          <Text variant="body-sm/normal" color="text-strong">{children}</Text>
        </div>
      </div>
      {action && <Button size="small" variant="secondary" disabled={action.disabled} onClick={action.onClick}>{action.text}</Button>}
      {trailing}
      {onDismiss && <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={onDismiss} />}
    </div>
  </div></div>;
}
