import { Text, Tooltip } from "@/components/common";
import type { ConnectionMetadata } from "@/discord/connectionMetadata";
import { t, tx, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { assetURL } from "@/utils/cdn";
import "./connectionDetails.css";

export function connectionCount(count: number, locale: string) {
  return count < 1e6 ? count.toLocaleString(locale) : count.toLocaleString(locale, {
    notation: "compact", minimumFractionDigits: 1, maximumFractionDigits: 1,
  });
}

export function ConnectionDetails({ details }: { details: ConnectionMetadata }) {
  const locale = useLocale();
  return <div className="connectionDetails">
    {details.stats.map(({ label, count, percent, game }) => <Text key={game ?? label} variant="footnote/normal"
      className={count === undefined ? "connectionDetailsTag" : undefined}>
      {game && <Tooltip text={t(game)}><img src={assetURL(game === "HKUEZo" ? "44e2229fd99bc14e.png" : "9eb53b4fa3cc12d5.png")}
        alt={t(game)} width={16} height={16} /></Tooltip>}
      {count === undefined ? t(label) : tx(label, { count, value: connectionCount(count, locale) + (percent ? "%" : "") })}
    </Text>)}
    {details.createdAt && <Text variant="body-xs/normal" color="text-subtle">{t("9rfonh", {
      date: dateFormatter(locale, "connection", { month: "short", day: "numeric", year: "numeric" }).format(details.createdAt),
    })}</Text>}
  </div>;
}
