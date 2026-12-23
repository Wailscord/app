import { useState } from "react";
import { Heading, Modal, Text } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import type { DiscoveryChecklist } from "@/stores/actions/guildDiscovery";

interface Metric {
  current: number;
  minimum: number;
  percent?: boolean;
  title: MessageKey;
  description: MessageKey;
  label: MessageKey;
}

function unmetMetrics({ health_score: score, engagement_healthy, retention_healthy }: DiscoveryChecklist) {
  const metrics: Metric[] = [];
  if (!score) return metrics;
  const { avg_nonnew_participators: visits, avg_nonnew_communicators: chats, perc_ret_w1_intentful: retention } = score;
  if (!engagement_healthy && visits != null && chats != null) {
    if (visits < 40) metrics.push({ current: visits, minimum: 40, title: "sEzDIR", description: "zNp3Kg", label: "BtTX9L" });
    if (chats < 20) metrics.push({ current: chats, minimum: 20, title: "fWQTbv", description: "Tl8MR6", label: "PFQI7l" });
  }
  if (!retention_healthy && retention != null) {
    metrics.push({ current: Math.floor(100 * retention), minimum: 10, percent: true, title: "YF6x21", description: "kMBzFj", label: "WpwyIi" });
  }
  return metrics;
}

function MetricDetail({ metric }: { metric: Metric }) {
  const { current, minimum, percent, title, description, label } = metric;
  const low = current / minimum < 0.33;
  const unit = percent ? "%" : "";
  return <section className="guildDiscoveryMetric">
    <Heading level={3} variant="heading-sm/semibold">{t(title)}</Heading>
    <div>{tx(description)}</div>
    <progress className={low ? "critical" : undefined} value={current} max={minimum} aria-label={t(label)} />
    <div className="guildDiscoveryNumbers">
      <div><Text variant="body-md/semibold" color={low ? "text-feedback-critical" : "text-feedback-warning"}>{t("YMor7k", { count: current })}{unit}</Text>
        {t(label)}<sup>1</sup></div>
      <div><Text variant="body-sm/semibold">{t("YMor7k", { count: minimum })}{unit}</Text>{t("A+mTPq")}</div>
    </div>
  </section>;
}

export function DiscoveryHealth({ data }: { data: DiscoveryChecklist }) {
  const [open, setOpen] = useState(false);
  if (data.health_score_pending) return data.size ? tx("ALtXIF", { checkBackHook: (children, key) => <strong key={key}>{children}</strong> })
    : t("6S/96D", { minMembers: 200 });
  if (data.healthy) return t("rTWJwX");
  const metrics = unmetMetrics(data);
  return <>
    {t("LjqS0G")}
    {!data.engagement_healthy && <div className="guildDiscoveryCritical">{t("X8Lt77")}</div>}
    {!data.retention_healthy && <div className="guildDiscoveryCritical">{t("esdy89")}</div>}
    {metrics.length > 0 && <button className="guildSafetyLink wc-focus-ring" type="button" onClick={() => setOpen(true)}>{t("qyiTH8")}</button>}
    {open && <Modal className="guildHealthDetails" title={t("+GHxPy")} onClose={() => setOpen(false)}>
      <Text variant="body-sm/normal">{t("QOs3XA")}</Text>
      {metrics.map((metric) => <MetricDetail key={metric.label} metric={metric} />)}
      <Text variant="body-sm/normal"><sup>1 </sup>{t("tN5kb2")}</Text>
    </Modal>}
  </>;
}
