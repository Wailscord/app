import { Button, Text } from "@/components/common";
import { canonicalGameId } from "@/discord/games";
import { t } from "@/i18n";
import { HourglassIcon } from "@/icons";
import { getApplication, useApplications } from "@/stores/applications";
import { useAccountLink } from "@/views/gameProfile/useAccountLink";

export function BoardAppStatus({ applicationId, hasData }: { applicationId: string; hasData: boolean }) {
  const app = useApplications(() => getApplication(applicationId));
  const { linkable, relinkable, busy, connect } = useAccountLink(applicationId);
  if (linkable || relinkable) return <div className="up-boardAppLink"><div>
    <Text variant="heading-xs/medium">{t(relinkable ? "9WarGY" : "UDPRLO")}</Text>
    <Text variant="body-xs/normal" color="text-subtle">{t(relinkable ? "qgxnKe" : "OW/2al")}</Text>
  </div><Button size="small" submitting={busy} onClick={() => void connect()}>{t(relinkable ? "vD60Pv" : "S0W8Z5")}</Button></div>;
  if (hasData || !app) return null;
  return <div className="up-boardAppSyncing"><HourglassIcon size="xxs" color="currentColor" />
    <Text variant="body-sm/medium" color="text-subtle">{t(canonicalGameId(app) ? "z5K4Uv" : "dHt+Mt")}</Text></div>;
}
