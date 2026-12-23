import { useRef, type RefObject } from "react";
import { Button, Text } from "@/components/common";
import { AnchoredLayer } from "@/components/common/layer/Layer";
import { t } from "@/i18n";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import "./studentHub.css";

export function HubPrivacyTip({ target }: { target: RefObject<HTMLElement | null> }) {
  const layer = useRef<HTMLDivElement>(null);
  if (!useDiscoveryContent(DiscoveryContent.STUDENT_HUB_PRIVACY_SETTINGS_TOOLTIP, true)) return null;
  return <AnchoredLayer target={target} layerRef={layer} position="bottom" align="center" spacing={12}>
    {() => <div className="hub-privacyTip">
      <Text variant="body-sm/normal" color="none">{t("rdzeVP")}</Text>
      <Button variant="overlay-primary" fullWidth onClick={closeHubPrivacyTip}>{t("NX+WJN")}</Button>
    </div>}
  </AnchoredLayer>;
}

export function closeHubPrivacyTip() {
  void dismissDiscoveryContent(DiscoveryContent.STUDENT_HUB_PRIVACY_SETTINGS_TOOLTIP).catch(() => { });
}
