import { XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { needsReleaseWarning, requiredUpdateMessage, useSettingsRuntime } from "@/views/settings/runtime";
import { openSettings } from "@/views/settings";

export function UpdateNotice() {
  const { update, dismissed } = useSettingsRuntime();
  if (!update || !needsReleaseWarning(update) || update.releaseSince === dismissed) return null;
  const version = update.localHostAhead ? `desktop ${update.installed?.hostVersion}`
    : update.hostOutdated ? `desktop ${update.latestHost}`
    : update.hostRepacked ? `a new package for desktop ${update.latestHost}`
    : update.nativeOutdated ? `native build ${update.latestNativeBuild}`
    : update.moduleChanges?.length ? "a desktop module update"
    : update.localWebAhead ? `web build ${update.installed?.webBuildNumber}`
    : `web build ${update.latestWebBuild || update.latestWebVersionHash.slice(0, 7)}`;
  const message = update.archiveChanges?.length ? "Installed Discord files differ from the supported release."
    : update.runtimeChanges ? "Your installed Discord runtime differs from the supported release."
    : update.localWebRepacked && update.level === "web-changed" ? "The installed web client has a different hash."
    : `Discord released ${version}.`;
  const required = requiredUpdateMessage(update);
  return <div className={`notice_notice ${required || update.level === "host-changed" ? "notice_colorDanger" : "notice_colorWarning"}`} role="status">
    {update.level === "none" ? "Wailscord couldn't confirm compatibility with Discord." : `${required || message} Some features may stop working until Wailscord updates.`}
    <button className="notice_button" onClick={() => openSettings("wailscord-updates")}>Details</button>
    <button className="notice_closeButton" aria-label={t("WAI6xu")} onClick={() => useSettingsRuntime.setState({ dismissed: update.releaseSince })}><XSmallIcon size="sm" className="notice_closeIcon" /></button>
  </div>;
}
