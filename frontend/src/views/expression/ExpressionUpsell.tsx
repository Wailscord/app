import { useRef } from "react";
import { Button, useFocusLock } from "@/components/common";
import { NitroWheelIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import "./expressionUpsell.css";

export function ExpressionUpsell({ title, text, close, buy }: { title: string; text: string; close(): void; buy(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusLock(ref);
  return <div ref={ref} className="expressionUpsell" role="dialog" tabIndex={-1} aria-label={title}>
    <button className="expressionUpsellClose wc-focus-ring" type="button" aria-label={t("ti7FrI")} onClick={close}><XSmallIcon size="md" /></button>
    <NitroWheelIcon size="custom" width={64} height={64} />
    <strong>{title}</strong><p>{text}</p>
    <Button onClick={buy}>{t("BmJkbd")}</Button>
  </div>;
}
