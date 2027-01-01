import { useEffect, useState } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { discoveryRequirements, type DiscoveryChecklist } from "@/stores/actions/guildDiscovery";
import { DiscoveryRequirements } from "./DiscoveryRequirements";

export function DiscoveryPanel({ guild, onSafety }: { guild: Guild; onSafety: () => void }) {
  const [result, setResult] = useState<DiscoveryChecklist | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    void discoveryRequirements(guild.id, () => active).then((value) => {
      if (active) setResult(value);
    }, () => { if (active) setResult(null); });
    return () => { active = false; };
  }, [guild.id, attempt]);
  if (result === null) return <div className="guildSettingsRow"><Text role="alert">{t("O1iRT8")}</Text>
    <Button size="small" onClick={() => { setResult(undefined); retry(attempt + 1); }}>{t("hxmQ/e")}</Button></div>;
  if (!result) return <div className="guildDiscoveryRequirements guildDiscoveryLoading" role="status">
    <Heading variant="heading-sm/semibold" color="text-default">{t("e1gm0f")}</Heading><Spinner /></div>;
  return <DiscoveryRequirements guild={guild} data={result} onSafety={onSafety} />;
}
