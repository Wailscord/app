import type { ReactNode } from "react";
import { KeyCombo, Spinner, Text } from "@/components/common";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon, ChevronLargeRightIcon } from "@/icons";

export function Section({ title, trailing, children }: { title: string; trailing?: ReactNode; children: ReactNode }) {
  return <section className="modSection">
    <div className="modSectionTitle"><Text tag="h3" variant="body-md/medium" color="text-strong">{title}</Text>{trailing}</div>
    <div className="modRows">{children}</div>
  </section>;
}

interface RowProps { icon: ReactNode; name: string; strong?: boolean; children: ReactNode; open?(): void }
export function Row({ icon, name, strong, children, open }: RowProps) {
  const weight = strong ? "body-sm/semibold" : "body-sm/medium";
  const content = <>
    <span className="modRowIcon">{icon}</span>
    <Text tag="span" variant={weight} className="modRowName">{name}</Text>
    <Text tag="span" variant={weight} color={open ? "interactive-text-default" : "text-default"} className="modRowValue">{children}</Text>
    {open && <ChevronLargeRightIcon size="custom" width={16} height={16} />}
  </>;
  return open ? <button type="button" className="modRow wc-focus-ring" onClick={open}>{content}</button> : <div className="modRow">{content}</div>;
}

export const RowSpinner = () => <Spinner type="spinningCircle" className="modRowSpinner" aria-label={t("ZTNur7")} />;

export function EscapeKey({ run }: { run(): void }) {
  return <button type="button" className="modEscape wc-focus-ring" aria-label={t("ti7FrI")} onClick={run}><KeyCombo shortcut="esc" /></button>;
}

export function PanelHeader({ back }: { back(): void }) {
  return <header className="modHeader">
    <button type="button" className="modBack wc-focus-ring" onClick={back}>
      <ArrowSmallLeftIcon size="custom" width={20} height={20} /><Text tag="span" variant="heading-sm/semibold" color="text-strong">{t("13/7kX")}</Text>
    </button>
    <EscapeKey run={back} />
  </header>;
}
