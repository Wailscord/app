import { Browser } from "@wailsio/runtime";
import { useEffect, useState } from "react";
import { Button, Heading, Text, Tooltip } from "@/components/common";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import { CircleErrorIcon, CircleInformationIcon } from "@/icons";
import { isMock, proxied } from "@/platform/native";
import { canViewInsights, fullInsights, serverInsights, type WeeklyOverview, type WeeklyStat } from "@/stores/actions/serverInsights";
import { useLurkingStore } from "@/stores/lurking";
import { useAccess } from "@/stores/channelAccess";
import { openSettings } from "@/views/settings/store";
import { useStreamerMode } from "@/views/settings/streamerMode";
import type { ServerEditorProps } from "./ServerEditor";
import "./serverInsights.css";

function number(value: number, locale: string) {
  return value.toLocaleString(locale, { maximumFractionDigits: 1, notation: value >= 1_000_000 ? "compact" : "standard" });
}

interface CardProps { title: MessageKey; tooltip?: MessageKey; stat?: WeeklyStat; percent?: boolean }
function Card({ title, tooltip, stat, percent }: CardProps) {
  const locale = useLocale();
  const change = stat?.change;
  return <section className="serverInsightCard">
    <Text tag="h3" variant="body-md/medium">{t(title)}{tooltip && <Tooltip text={t(tooltip)}>
      <span tabIndex={0} role="img" aria-label={t(tooltip)}><CircleInformationIcon size="xs" /></span>
    </Tooltip>}</Text>
    <Text variant="body-lg/semibold" color={stat ? "interactive-text-active" : "text-muted"}>
      {stat ? number(stat.value, locale) + (percent ? "%" : "") : t("jHpxwo")}
    </Text>
    {stat && <Text variant="body-xs/normal">
      {!!change && <svg viewBox="0 0 14 12" width={14} height={12} role="img" aria-label={t(change > 0 ? "8mcccd" : "NLl6Q3")} data-down={change < 0}>
        <path d="M7 0L13.9282 12H0.0717969L7 0Z" fill="currentColor" />
      </svg>}
      {change == null ? t("xO2msf") : t("nskeMw", { percentage: number(Math.abs(change), locale) })}
    </Text>}
  </section>;
}

function Summary({ id }: { id: string }) {
  const [overview, setOverview] = useState<WeeklyOverview>({});
  useEffect(() => {
    let mounted = true;
    void serverInsights(id, () => mounted).then((value) => { if (mounted) setOverview(value); }, () => {
      if (mounted) setOverview({ notice: "failure" });
    });
    return () => { mounted = false; };
  }, [id]);
  const { stats, notice } = overview;
  return <>
    {notice && <Notice failure={notice === "failure"} />}
    <Portal id={id} />
    {stats && <div className="serverInsightCards">
      <Card title="i0NorT" tooltip="KiRbLJ" stat={stats.visitors} />
      <Card title="DDAHdQ" tooltip="HxWUkU" stat={stats.communicators} />
      <Card title="hYeOqC" stat={stats.new_members} />
      <Card title="jj7OPw" tooltip="MQCslz" stat={stats.pct_retained} percent />
    </div>}
  </>;
}

function Notice({ failure, initial }: { failure: boolean; initial?: boolean }) {
  return <div className="serverInsightsNotice" role={failure ? "alert" : initial ? "none" : "status"}>
    {failure ? <CircleErrorIcon size="sm" /> : <CircleInformationIcon size="sm" />}
    <Text variant="body-sm/medium">{t(failure ? "Iju63e" : "FsgE/B")}</Text>
  </div>;
}

function Portal({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  function open() {
    if (!canViewInsights(id)) return;
    const url = `https://discord.com/developers/servers/${id}`;
    if (isMock) window.open(url, "_blank", "noopener,noreferrer");
    else void Browser.OpenURL(url).catch(() => setFailed(true));
  }
  return <div className="serverInsightsPortal">
    <Text variant="body-sm/normal">{t("A5vswv")}</Text>
    <Button onClick={open}>{t("Uskgxx")}</Button>
    {failed && <Text color="text-feedback-critical" role="alert">{t("Iju63e")}</Text>}
  </div>;
}

export default function ServerInsights({ guild }: ServerEditorProps) {
  const streaming = useStreamerMode((state) => state.enabled);
  const connected = useLurkingStore((state) => state.connected);
  const available = useAccess(() => canViewInsights(guild.id));
  const full = fullInsights(guild);
  if (!available || !connected) return <Text role="alert">{t("RW4lJz")}</Text>;
  return <section className="serverInsights">
    <Heading variant="heading-lg/semibold">{t("0wWfUG")}</Heading>
    <Text className="serverInsightsDescription" variant="body-sm/normal">{tx("NIZ60a", {})}</Text>
    {full && !streaming ? <Summary key={guild.id} id={guild.id} /> : <>
      {!full && <Notice initial failure={false} />}<Portal id={guild.id} />
      {streaming && <div className="serverInsightPrivate">
        <img alt="" width={288} height={162} src={proxied("https://cdn.discordapp.com/assets/content/5324ca0a8264aa1122411939df44225b50d340cec24eb1bde824e850cb32e379.svg")} />
        <Button onClick={() => openSettings("streamer-mode")}>{t("Br1ls3")}</Button>
      </div>}
    </>}
  </section>;
}
