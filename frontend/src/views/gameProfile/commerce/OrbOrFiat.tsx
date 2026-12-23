import { getLocale, tx } from "@/i18n";
import { OrbsIcon } from "@/icons";

export function OrbOrFiat({ orbs, fiat }: { orbs: number; fiat: string }) {
  return <span className="orbOrFiat">{tx("Kkah9a", {
    price1Hook: (_children, key) => <strong key={key}>{tx("0oZGvW", { orbPrice: orbs.toLocaleString(getLocale()), orbIconHook: (_icon, icon) => <OrbsIcon key={icon} size="xs" /> })}</strong>,
    price2Hook: (_children, key) => <strong key={key}>{fiat}</strong>,
  })}</span>;
}
