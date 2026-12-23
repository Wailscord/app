import { useState, type ReactNode, type RefObject } from "react";
import { Anchor, Button, DiscoveryCoachmark } from "@/components/common";
import { t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { ageGroupControls, inferredAdult } from "@/stores/actions/ageGroup";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { ageBlog, ageHelp } from "./AccountAgeGroup";
import { settingError } from "./prefs";
import { openSettings } from "./store";

export function TeenProtections({ target, children }: { target: RefObject<HTMLElement | null>; children: ReactNode }) {
  const status = useCurrentUser()?.age_verification_status;
  const gates = useDataRestrictions((s) => s.ageGates);
  const [verifying, setVerifying] = useState(false);
  const { group, showNotice } = ageGroupControls(status, gates, true);
  const shown = useDiscoveryContent(DiscoveryContent.TINY_BRONCO, showNotice && status !== inferredAdult);
  const teen = group === "teen";
  function dismiss() {
    void dismissDiscoveryContent(DiscoveryContent.TINY_BRONCO).catch(settingError);
  }
  if (verifying) return <AgeVerification onClose={() => setVerifying(false)} />;
  if (!shown) return children;
  return <DiscoveryCoachmark shown target={target} position="top" align="end" onClose={dismiss} title={t("GdTVPF")}
    graphic={<img src={assetURL("397709a27ee3c251.svg")} alt="" />}
    body={<>
      {t(teen ? "f7c7qE" : "jssaTD")}{" "}
      {teen ? <button type="button" className="accountAgeLink" onClick={() => { dismiss(); setVerifying(true); }}>{t("ZzcLhc")}</button>
        : <Anchor href={ageBlog}>{t("Bp/1dq")}</Anchor>}
    </>}
    actions={<Button onClick={() => {
      dismiss();
      if (teen) openContentLink(ageHelp);
      else openSettings("account-standing");
    }}>{t(teen ? "+7NlgO" : "jjpcno")}</Button>} />;
}
