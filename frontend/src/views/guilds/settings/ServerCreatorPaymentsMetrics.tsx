import { Fragment, useState, type ReactNode } from "react";
import { Text, Tooltip } from "@/components/common";
import { t, tx, useLocale } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, CircleCheckIcon, CircleInformationIcon, CircleXIcon, UserIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import { creatorTeamsUrl, paymentStatus, paymentSummary, type PaymentOverview, type PaymentPeriod } from "@/stores/actions/serverCreatorPayments";
import { storeAssetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { billingMoney } from "@/views/billing/data";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { useSettingsPermissions } from "./access";
import { CreatorInfo } from "./CreatorInfo";
import { PaymentSection } from "./PaymentSection";

interface OverviewProps extends PaymentOverview {
  panel: CreatorPanelProps;
}

function Metric({ label, value, trend, percent }: { label: string; value: ReactNode; trend?: number; percent?: boolean }) {
  const delta = trend == null ? null : `${trend >= 0 ? "+" : ""}${percent ? `${Math.floor(trend * 100)}%` : trend}`;
  return <section className="creatorPaymentMetric" aria-label={label}>
    <Text variant="body-xs/medium" color="interactive-text-default">{label}</Text>
    <Text variant="heading-xl/medium" color="text-strong">{value}</Text>
    {trend != null && <Text variant="body-md/normal" className="creatorPaymentTrend" data-negative={trend < 0}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path d="M12.5 3.33334V5H17.1583L11.6667 10.4917L8.33333 7.15834L0 15.4917L1.175 16.6667L8.33333 9.50834L11.6667 12.8417L18.3333 6.175V10.8333H20V3.33334H12.5Z" fill="currentColor" />
      </svg>{t("OTHOvZ", { value: delta })}
    </Text>}
  </section>;
}

interface ListingRow {
  listing: Pick<RoleListing, "id" | "name" | "application_id" | "published" | "image_asset">;
  count?: number;
  price: number;
}

function ListingTable({ products, rows }: { products: boolean; rows: ListingRow[] }) {
  const [sort, setSort] = useState({ column: 0, descending: false });
  if (!rows.length) return null;
  const labels = products ? [t("OGpGqO"), t("vpHXJ0"), t("VodAGZ")] : [t("2Uiha2"), t("zu8go1"), t("NcrbWI")];
  const sortedRows = products ? rows.toSorted((a, b) => {
    const left = sort.column === 0 ? a.listing.name.toLowerCase() : sort.column === 1 ? a.count ?? 0 : a.price;
    const right = sort.column === 0 ? b.listing.name.toLowerCase() : sort.column === 1 ? b.count ?? 0 : b.price;
    return left === right ? 0 : (left < right ? -1 : 1) * (sort.descending ? -1 : 1);
  }) : rows;
  return <div className="creatorPaymentTable">
    <table aria-label={t("ofmOzb")}><thead><tr>{labels.map((label, column) => {
      const sorted = products && column === sort.column;
      return <th scope="col" key={column} aria-sort={sorted ? sort.descending ? "descending" : "ascending" : undefined}>
        {products ? <button type="button" className="wc-focus-ring" onClick={() => setSort({ column, descending: sorted && !sort.descending })}>
          {label}{sorted && <ChevronSmallDownIcon size="xs" />}
        </button> : label}
      </th>;
    })}</tr></thead><tbody>
      {sortedRows.map(({ listing, count, price }) => {
        const image = storeAssetURL(listing.application_id, listing.image_asset?.id, 128);
        return <tr key={listing.id}>
          <td><div className="creatorPaymentListing">{image && <img src={image} alt="" width={20} height={20} />}
            <span>{listing.name}{products && !listing.published && <Text tag="span" variant="body-xs/medium">{t("TJ4CCy")}</Text>}</span>
          </div></td>
          <td>{count ?? "-"} <UserIcon size="md" /></td>
          <td>{billingMoney(price, "usd")}</td>
        </tr>;
      })}
    </tbody></table>
  </div>;
}

function ScheduledIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" fill="currentColor" d="M10 20C15.5228 20 20 15.5228 20 10C20 4.47715 15.5228 0 10 0C4.47715 0 0 4.47715 0 10C0 15.5228 4.47715 20 10 20ZM7.5 5.5V6.17157C7.5 6.30418 7.55268 6.43136 7.64645 6.52513L10 8.87868L12.3536 6.52513C12.4473 6.43136 12.5 6.30418 12.5 6.17157V5.5H7.5ZM6.58579 7.58579L9 10L6.58579 12.4142C6.21071 12.7893 6 13.298 6 13.8284V15C6 15.5523 6.44772 16 7 16L13 16C13.5523 16 14 15.5523 14 15V13.8284C14 13.298 13.7893 12.7893 13.4142 12.4142L11 10L13.4142 7.58579C13.7893 7.21071 14 6.70201 14 6.17157V5C14 4.44772 13.5523 4 13 4H7C6.44772 4 6 4.44772 6 5V6.17157C6 6.70201 6.21071 7.21071 6.58579 7.58579Z" /></svg>;
}

function DeferredIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.5605 11L11.2646 8.706L12.6842 7.294L17.4023 12.009L12.6822 16.708L11.2656 15.292L13.5685 13H2C2.50429 18.045 6.7842 22 11.9744 22C17.5025 22 22 17.513 22 12C22 6.487 17.5025 2 11.9744 2C6.7842 2 2.50429 5.954 2 11H13.5605Z" /></svg>;
}

function Status({ period }: { period: PaymentPeriod }) {
  const locale = useLocale();
  const status = paymentStatus(period);
  if (status == null) return "-";
  if (status instanceof Date || status === "pending" || status === "scheduled") {
    const label = status instanceof Date ? t("I6YOjS", { payoutDate: status.toLocaleDateString(locale, { month: "short", day: "numeric" }) })
      : status === "pending" ? t("G5ATX6") : t("ubdQTt");
    return <span data-payment="scheduled">{label} <ScheduledIcon /></span>;
  }
  if (status === "paid") return <span data-payment="paid">{t("eoSslJ")} <CircleCheckIcon size="md" /></span>;
  if (status === "deferred") return <span data-payment="deferred">{t("OtZ5kz")} <DeferredIcon /></span>;
  return <span data-payment="error">{status === "canceled" ? t("0SrNPx") : status === "review" ? t("rppxMj") : t("TSC803")} <CircleXIcon size="sm" /></span>;
}

function HistoryTable({ products, periods, names }: { products: boolean; periods: PaymentPeriod[]; names: Map<string, string> }) {
  const locale = useLocale();
  const month = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" });
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  function toggle(key: number) {
    setOpen((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  return <div className="creatorPaymentTable creatorPaymentHistory">
    <table aria-label={t("+5Rmhl")}><thead><tr>
      <th scope="col">{t("fThnXa")}</th>
      <th scope="col">{products ? t("VodAGZ") : t("/MWnxs")} <Tooltip text={t("q3PkL5")}>
        <span tabIndex={0} role="img" aria-label={t("q3PkL5")}><CircleInformationIcon size="xs" /></span>
      </Tooltip></th>
      <th scope="col">{t("oypxxw")} <Tooltip text={t("cIGvZI")}>
        <span tabIndex={0} role="img" aria-label={t("cIGvZI")}><CircleInformationIcon size="xs" /></span>
      </Tooltip></th>
    </tr></thead><tbody>{periods.map((period) => {
      const expanded = open.has(period.month);
      return <Fragment key={period.month}>
        <tr><td><button type="button" className="wc-focus-ring" aria-expanded={expanded} onClick={() => toggle(period.month)}>
          <ChevronSmallRightIcon size="xs" />{month.format(period.month)}
        </button></td><td>{billingMoney(period.amount, "usd")}</td><td><Status period={period} /></td></tr>
        {expanded && Array.from(period.lines, ([id, line]) => <tr key={id} className="creatorPaymentDetail">
          <td>{names.get(id) ?? (products ? "-" : `[${t("4tEmXR")}]`)}</td><td>{billingMoney(line.amount, "usd")}</td><td />
        </tr>)}
      </Fragment>;
    })}</tbody></table>
  </div>;
}

export default function ServerCreatorPaymentsMetrics({ panel, periods, counts }: OverviewProps) {
  const { application, guild, section, readOnly } = panel;
  const products = section === "products";
  const team = application?.team;
  const permissions = useSettingsPermissions(guild);
  const insightsURL = `https://discord.com/developers/servers/${guild.id}/analytics/premium-membership`;
  const payoutURL = team && `${creatorTeamsUrl}/${team.id}/payout-settings`;
  const { current, revenue, change, paymentsChange } = paymentSummary(periods);
  const rows: ListingRow[] = [];
  const names = new Map<string, string>();
  let members = 0;
  if (products) {
    for (const listing of panel.products) {
      const { id, name, application_id, published, image_asset, price_tier } = listing;
      if (name) names.set(id, name);
      const count = current?.lines.get(id)?.purchases ?? 0;
      if (name && price_tier != null && (published || count > 0)) {
        rows.push({ listing: { id, name, application_id, published, image_asset: image_asset ?? undefined }, count, price: price_tier });
      }
    }
  } else {
    for (const group of panel.groups) {
      for (const listing of group.subscription_listings) {
        names.set(listing.id, listing.name);
        if (listing.soft_deleted) continue;
        const count = counts?.[listing.role_id];
        members += count ?? 0;
        rows.push({ listing, count, price: listing.subscription_plans[0]?.price ?? 0 });
      }
    }
  }
  return <>
    {!products && !!(permissions & Permissions.VIEW_CREATOR_MONETIZATION_ANALYTICS) && <CreatorInfo>
      {tx("2raBCT", { insightsURL, $link: (children, key) => <a key={key} {...contentLink(insightsURL)}>{children}</a> })}
    </CreatorInfo>}
    <PaymentSection title={t("ofmOzb")}>
      <div className="creatorPaymentCards">
        <Metric label={t("iY1jW3")} value={billingMoney(revenue, "usd")} trend={change} percent />
        {products ? <Metric label={t("R3PCmW")} value={current?.payments ?? "-"} trend={paymentsChange ?? 0} />
          : <Metric label={t("cXyw2/")} value={<>{members} <UserIcon size="md" /></>} trend={paymentsChange} />}
      </div>
      <ListingTable products={products} rows={rows} />
    </PaymentSection>
    <PaymentSection title={t("+5Rmhl")}>
      <Text variant="body-sm/medium">{periods.length ? t("9Ub4KY") : t("RrtXuy")} {payoutURL && !readOnly &&
        tx("d1sCiW", { url: payoutURL, $link: (children, key) => <a key={key} {...contentLink(payoutURL)}>{children}</a> })}</Text>
      {periods.length > 0 && <HistoryTable periods={periods} products={products} names={names} />}
    </PaymentSection>
  </>;
}
