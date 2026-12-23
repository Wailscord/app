import { Tooltip } from "@/components/common";
import { hasSocialLayerIntegration } from "@/discord/connections";
import type { TestModeApplication } from "@/extensions/api";
import { Slot } from "@/extensions/Slot";
import { WrenchIcon, XSmallIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { toggleSDKTools, useSDKTools } from "@/stores/sdkTools";
import { isApplicationInTestMode, resetApplicationTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useStreamerMode } from "@/views/settings/streamerMode";

export function TestModeNotice() {
  const application = useApplicationTestMode((s) => s.application);
  const embedded = useApplicationTestMode((s) => s.originURL !== null);
  const generation = useApplicationTestMode((s) => s.authorizationGeneration);
  const streaming = useStreamerMode((s) => s.enabled);
  const open = useSDKTools((s) => s.panel?.applicationId === application?.id);
  const originUrl = useApplicationTestMode((s) => s.originURL ?? undefined);
  const branches = useApplicationTestMode((s) => s.branchesLoading ? "loading" as const : s.branchesError != null ? "unavailable" as const : s.branches.length);
  if (!application || !isApplicationInTestMode(application.id)) return null;
  const socialLayer = hasSocialLayerIntegration(application);
  const details: TestModeApplication = {
    id: application.id, name: application.name, embedded, originUrl, socialLayer,
    branches: !embedded && application.primary_sku_id != null ? branches : undefined,
  };
  return <div className="notice_notice notice_colorWarning sdkTestNotice" role="status">
    <span>{tx(embedded ? "1qxVe4" : "Fv5HrE", { applicationName: application.name })}</span>
    <div className="sdkNoticeActions">
      {!streaming && <Slot key={generation} name="testMode.actions" props={{ application: details }} />}
      {socialLayer && <Tooltip text={t("9Isknj")} position="bottom">
        <button className="sdkNoticeAction wc-focus-ring" aria-label={t("9Isknj")} aria-pressed={open} onClick={() => toggleSDKTools(application.id)}>
          <WrenchIcon size="xs" />
        </button>
      </Tooltip>}
      <button className="sdkNoticeAction wc-focus-ring" aria-label={t("WAI6xu")} onClick={resetApplicationTestMode}><XSmallIcon size="sm" /></button>
    </div>
  </div>;
}
