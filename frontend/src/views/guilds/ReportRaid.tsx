import { useState } from "react";
import { Anchor, Button, Checkbox, Modal } from "@/components/common";
import { announce } from "@/components/common/announce";
import { t, tx } from "@/i18n";
import { canManageIncident } from "@/stores/actions/guildIncidents";
import { raidBehaviors, reviewRaidReport, type RaidBehavior } from "@/stores/actions/reportRaid";
import { openModal } from "@/views/menus/shared";

const help = "https://support.discord.com/hc/articles/10989121220631";

export function openReportRaid(guildId: string): void {
  if (!canManageIncident(guildId)) return;
  const report = reviewRaidReport(guildId);
  openModal((close) => <ReportRaid report={report} close={close} />);
}

function ReportRaid({ report, close }: { report: () => Promise<void>; close: () => void }) {
  const [selected, setSelected] = useState<RaidBehavior[]>([]);
  function submit() {
    report().catch((error: unknown) => console.warn("[raid] Could not send the report", error));
    announce(t("54qByS"));
    close();
  }
  return <Modal title={t("uYPGsS")} onClose={close}
    subtitle={tx("Hg8Ee7", { $link: (children, key) => <Anchor key={key} href={help}>{children}</Anchor> })}
    footer={<><Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button><Button onClick={submit}>{t("geKm7t")}</Button></>}>
    <div role="group" aria-label={t("uYPGsS")} style={{ display: "grid", gap: "var(--space-12)" }}>
      {raidBehaviors.map(({ value, label }) => <Checkbox key={value} checked={selected.includes(value)}
        onChange={(checked) => setSelected((previous) => checked ? [...previous, value] : previous.filter((item) => item !== value))}>
        {t(label)}
      </Checkbox>)}
    </div>
  </Modal>;
}
