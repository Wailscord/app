import { type ReactNode } from "react";
import { Heading, Text } from "@/components/common";
import { getLocale, t, type FormatValues, type MessageKey } from "@/i18n";
import { CheckmarkLargeIcon, XSmallIcon } from "@/icons";
import { planRate } from "@/views/billing/data";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { basicSKU, nitroSKU } from "@/views/nitroSubscription/offers";
import { cardPlans, listPrice, loadNitroPlans } from "./nitroPlanPrices";
import { useShopRequest } from "./useShopRequest";
import "./nitroPlans.css";

interface Row { label: MessageKey; values?: FormatValues; basic?: ReactNode; nitro?: ReactNode; both?: true; boosts?: true }
const rows = (): Row[] => [
  { label: "vaDeDV", both: true }, { label: "DmfiwT", both: true }, { label: "OuItFi", both: true }, { label: "9kRJS8", both: true },
  { label: "ufhQC+", basic: t("M6qV8j"), nitro: t("EaBfeq") }, { label: "VwxlMw", nitro: t("XdN6KU") },
  { label: "nyhDpw", boosts: true, values: { numBoosts: 2, percentageOff: new Intl.NumberFormat(getLocale(), { style: "percent" }).format(0.3) } },
  { label: "tFbcuM" }, { label: "86GtGH" }, { label: "aR/zTk" }, { label: "IzrZHz" }, { label: "HwNg/Z" }, { label: "y+HHL9", both: true, boosts: true },
  { label: "qQxxVc", both: true }, { label: "xi0NBE" }, { label: "MfsUHm" }, { label: "il8+nC" }, { label: "8crdzJ", values: { maxChars: 4000 } },
  { label: "93xPy3" }, { label: "5BJqNF" },
];

function Included({ value }: { value: boolean }) {
  return value ? <CheckmarkLargeIcon size="md" aria-label={t("tq+6t/")} /> : <XSmallIcon size="md" color="var(--icon-muted)" aria-label={t("l4qZrp")} />;
}

function monthly(plans: readonly BoostPlan[] | undefined, id: string) {
  const plan = plans?.find((row) => row.id === id), price = listPrice(plans, id);
  return plan && price ? planRate({ ...plan, price: price.amount, currency: price.currency }) : "\u2026";
}

export function NitroPlanTable({ title, creditsOnly = false }: { title: MessageKey; creditsOnly?: boolean }) {
  const { data } = useShopRequest(loadNitroPlans);
  const strong = (text: ReactNode) => <Text tag="span" variant="body-md/semibold" color="text-strong">{text}</Text>;
  return <section className="planTable">
    <Heading variant="heading-xxl/semibold">{t(title)}</Heading>
    <div>
      {title === "FIbMh9" && <Text tag="span" className="planTablePill" variant="body-xs/semibold" color="none">{t("o/oRJB")}</Text>}
      <table aria-label={t(title)}>
        <thead><tr><th scope="col"><Text tag="span" variant="heading-lg/semibold" color="text-strong">{t("ED4UVD")}</Text></th>
          <th scope="col"><Text tag="span" variant="nitro-sm" color="text-strong">{t("t9uG/o")}</Text></th>
          <th scope="col"><Text tag="span" variant="nitro-sm" color="text-strong">{t("lG6a5x")}</Text></th></tr></thead>
        <tbody>
          <tr><th scope="row">{t("09yRK3")}</th><td>{strong(monthly(data, cardPlans[basicSKU].month))}</td><td>{strong(monthly(data, cardPlans[nitroSKU].month))}</td></tr>
          {rows().filter((row) => !creditsOnly || !row.boosts).map(({ label, values, basic, nitro, both }) => <tr key={label}><th scope="row">{t(label, values)}</th>
            <td>{basic ? strong(basic) : <Included value={!!both} />}</td><td>{nitro ? strong(nitro) : <Included value />}</td></tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}
