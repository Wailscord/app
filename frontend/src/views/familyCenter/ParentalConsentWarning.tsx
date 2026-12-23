import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Modal, Text } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { dismissDiscoveryContent, DiscoveryContent } from "@/stores/discovery";
import {
  presentFamilyConsentWarning, selectFamilyTab, startFamilyConsentWarningLifecycle, useFamilyCenter,
  type FamilyConsentWarningPresentation,
} from "@/stores/familyCenter";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";
import { FamilyConnectionEntry } from "./FamilyInviteActions";
import "./parentalConsentWarning.css";

export function ParentalConsentWarning({ presentation, onClose }: { presentation: FamilyConsentWarningPresentation; onClose(): void }) {
  const dismissed = useRef(false);
  useLayoutEffect(() => {
    if (!presentation.markShown()) onClose();
  }, [presentation, onClose]);
  const dismiss = () => {
    if (dismissed.current || !presentation.isCurrent()) return false;
    dismissed.current = true;
    void dismissDiscoveryContent(DiscoveryContent.PARENTAL_CONSENT_GRACE_WARNING).catch(() => undefined);
    return true;
  };
  const close = () => { dismiss(); onClose(); };
  const primary = () => {
    const destination = presentation.primaryDestination();
    if (!destination || !dismiss()) { onClose(); return; }
    onClose();
    if (destination === "requests") {
      selectFamilyTab("requests");
      openSettings("family-center");
    } else openModal((closeEntry) => <FamilyConnectionEntry onClose={closeEntry} />);
  };
  const days = presentation.daysRemaining;
  const title = days === 0 ? t("Zo5YZD") : t("b4sYUn", { count: days });
  const subtitle = days === 0 ? t("CRZBSY") : t("mQcGGY", { count: days });
  return <Modal aria-label={title} className="parentalConsentWarning" onClose={close} onClosing={() => { dismiss(); }}>
    <img className="parentalConsentWarningGraphic" alt="" src={proxied("https://cdn.discordapp.com/assets/content/f476cb6f746195eb40948b6e306ee343417b7b78be15a0e4f7930f8efdb3d0d4.svg")} />
    <div className="parentalConsentWarningCopy">
      <Heading variant="heading-xl/semibold" color="text-strong">{title}</Heading>
      <Text variant="body-md/normal" color="text-subtle">{subtitle}</Text>
    </div>
    <div className="parentalConsentWarningActions">
      <Button onClick={primary} autoFocus>{t("Kp7sjX")}</Button>
      <Button variant="secondary" onClick={close}>{t("hST5o8")}</Button>
    </div>
  </Modal>;
}

export function ParentalConsentWarningLayer() {
  const state = useFamilyCenter();
  const auth = useUserStore((current) => current.authSession);
  const gateway = useLurkingStore();
  const modalOpen = useModalOpen();
  const [displayed, setDisplayed] = useState<FamilyConsentWarningPresentation | null>(null);
  const close = useCallback(() => setDisplayed(null), []);
  useEffect(startFamilyConsentWarningLifecycle, []);
  useEffect(() => {
    if (displayed) {
      if (!displayed.isCurrent()) setDisplayed(null);
    } else if (!modalOpen) {
      const presentation = presentFamilyConsentWarning();
      if (presentation) setDisplayed(presentation);
    }
  }, [state, auth, gateway, modalOpen, displayed]);
  return displayed?.isCurrent() ? <ParentalConsentWarning presentation={displayed} onClose={close} /> : null;
}
