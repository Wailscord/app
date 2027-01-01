import { useId, type ReactNode } from "react";
import { t } from "@/i18n";
import "./cardStack.css";

export function CardStack({ label, expand, children, more }: { label: string; expand(): void; children: ReactNode; more?: boolean }) {
  const id = useId();
  return <section className="up-stack" aria-labelledby={id} data-more={more || undefined}>
    <h3 id={id} className="hiddenVisually">{label}</h3>
    <div className="up-stackCards">{children}</div>
    <button type="button" aria-label={t("OBCR+p")} className="up-stackPeek" onClick={expand}><span className="up-overlay" /></button>
  </section>;
}
