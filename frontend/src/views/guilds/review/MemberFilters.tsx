import type { ReactNode } from "react";
import { Button, Popout, Text, Tooltip } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { ArrowsUpDownIcon, FiltersHorizontalIcon } from "@/icons";
import { DateMenu, JoinMethodMenu, RoleMenu, SignalMenu, SortMenu, type FilterProps } from "./FilterMenus";

export function SortMembers(props: FilterProps) {
  return <Popout align="left" spacing={4} animation="fade" renderPopout={({ closePopout }) => <SortMenu {...props} close={closePopout} />}>
    <Button size="small" variant="secondary" icon={ArrowsUpDownIcon} aria-haspopup="menu">{t("XvNMNk")}</Button>
  </Popout>;
}

interface HeaderProps { name: MessageKey; className?: string; hint?: MessageKey; filtered?: boolean; sorted?: boolean; render?: (close: () => void) => ReactNode }
function Header({ name, className, hint, filtered, sorted, render }: HeaderProps) {
  const label = <Text tag="span" variant="body-sm/medium" color={sorted ? "text-brand" : filtered ? "text-strong" : "text-default"}>{t(name)}</Text>;
  if (!render) return <th scope="col" className={className}><div className="memberHeaderCell">{label}</div></th>;
  const button = <button type="button" aria-label={hint && t(hint)} aria-haspopup="menu" className="memberHeaderCell wc-focus-ring">
    {label}
    <FiltersHorizontalIcon size="custom" width={16} height={16} className="memberFilterIcon" color={filtered ? "var(--control-brand-foreground)" : "var(--text-muted)"} />
  </button>;
  const menu = <Popout spacing={4} align="left" animation="fade" renderPopout={({ closePopout }) => render(closePopout)}>{button}</Popout>;
  return <th scope="col" className={className}>{hint ? <Tooltip text={t(hint)} align="left"><div>{menu}</div></Tooltip> : menu}</th>;
}

interface HeadersProps extends FilterProps { manager: boolean; showCodes: boolean; select?: ReactNode }
export function MemberHeaders({ manager, showCodes, select, ...props }: HeadersProps) {
  const { filters, update } = props;
  const { sort = 1, joined, created } = filters;
  return <thead><tr>
    {select}
    <Header name="Es7n9c" />
    <Header name="xcKP1P" className="memberSmall" filtered={!!joined} sorted={sort === 2} render={manager ? (close) =>
      <DateMenu label="XMVinX" selected={joined} choose={(joined) => update({ joined })} close={close} /> : undefined} />
    <Header name="sPph4O" className="memberSmall" filtered={!!created} sorted={sort > 2} render={manager ? (close) =>
      <DateMenu label="D++Tgf" selected={created} choose={(created) => update({ created })} close={close} /> : undefined} />
    {manager && <Header name="yn0w1+" className="memberSmall" filtered={!!filters.invite || !!filters.source}
      render={(close) => <JoinMethodMenu {...props} showCodes={showCodes} close={close} />} />}
    <Header name="2SZsWX" className="memberMedium" filtered={!!filters.roles.length} render={(close) => <RoleMenu {...props} close={close} />} />
    <Header name="7V3759" className="memberSmall" hint="2cRO3R" filtered={!!filters.signals.length} render={(close) => <SignalMenu {...props} close={close} />} />
    <th className="memberSmall"><span className="hiddenVisually">{t("x8Nn4M")}</span></th>
  </tr></thead>;
}
