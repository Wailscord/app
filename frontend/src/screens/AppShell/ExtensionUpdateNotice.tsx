import { useState } from "react";
import { XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { openSettings } from "@/views/settings";
import { useAvailableUpdates } from "@/views/settings/extensionUpdates";

const dismissedKey = "wailscord.dismissedExtensionUpdates";

export function ExtensionUpdateNotice() {
  const updates = useAvailableUpdates();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(dismissedKey)?.split(" ") ?? []);
  const versions = updates.map(({ manifest }) => `${manifest.id}@${manifest.version}`);
  if (versions.every((version) => dismissed.includes(version))) return null;
  const [{ manifest }] = updates;
  return <div className="notice_notice notice_colorInfo" role="status">
    {updates.length === 1 ? `${manifest.name} ${manifest.version} is available.` : `${updates.length} extensions have updates.`}
    <button className="notice_button" onClick={() => openSettings("wailscord-extensions", { showUpdates: true })}>View</button>
    <button className="notice_closeButton" aria-label={t("WAI6xu")} onClick={() => {
      localStorage.setItem(dismissedKey, versions.join(" "));
      setDismissed(versions);
    }}><XSmallIcon size="sm" className="notice_closeIcon" /></button>
  </div>;
}
