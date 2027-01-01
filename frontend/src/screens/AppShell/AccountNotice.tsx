import { useState, type ReactNode } from "react";
import { Notice } from "@/components/common/Notice";
import { t } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { usePasskeyBackup } from "@/stores/accountSecurity";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useCurrentUser } from "@/stores/user";
import { ResendVerification, VerificationDialog } from "@/views/settings/ResendVerification";
import { openSettings } from "@/views/settings/store";
import { OfferNotice } from "./notices/offerNotices";
import { PremiumNotice } from "./notices/serviceNotices";
import { SurveyNotice } from "./notices/SurveyNotice";

function dismiss(content: typeof DiscoveryContent.NAGBAR_BOUNCED_EMAIL_NOTICE | typeof DiscoveryContent.NAGBAR_NOTICE_PASSKEY_BACKUP) {
  void dismissDiscoveryContent(content).catch((error) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("F8FvUy"), { kind: "error" });
  });
}

function PasskeyNotice({ userId, eligible }: { userId: string; eligible: boolean }) {
  const content = DiscoveryContent.NAGBAR_NOTICE_PASSKEY_BACKUP;
  const show = useDiscoveryContent(content, eligible);
  const backup = usePasskeyBackup(show ? userId : null);
  if (!show || !backup) return <SurveyNotice />;
  return <Notice kind="info" message={t("3qKN/h")} onDismiss={() => dismiss(content)}
    action={{ text: t("ff/XXy"), onClick: () => { dismiss(content); openSettings("account/mfa"); } }} />;
}

function EmailNotice({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const [change, setChange] = useState(false);
  const bounced = user?.has_bounced_email === true;
  const content = DiscoveryContent.NAGBAR_BOUNCED_EMAIL_NOTICE;
  const eligible = useDiscoveryContent(content, bounced);
  if (!user) return null;
  if (bounced) return eligible && <Notice kind="critical" message={t("7490vQ")} onDismiss={() => dismiss(content)}
    action={{ text: t("Vm8akB"), onClick: () => openSettings("account") }} />;
  if (!user.email || user.verified) return children;
  return <>
    <div className="notice_notice notice_colorDefault" role="status">
      {t("3sWbf3")}
      <ResendVerification key={user.email} userId={user.id} email={user.email} onChangeEmail={() => setChange(true)} />
    </div>
    {change && <VerificationDialog action="email" onClose={() => setChange(false)} />}
  </>;
}

export function AccountNotice({ children }: { children(rest: ReactNode): ReactNode }) {
  const user = useCurrentUser();
  const [claiming, setClaiming] = useState(false);
  if (!user) return null;
  const claim = user.email == null && user.phone == null;
  return <>
    {claim ? <Notice kind="critical" color="Default" message={t("f+Zaol")} action={{ text: t("fiNVin"), onClick: () => setClaiming(true) }} /> :
      children(<EmailNotice><OfferNotice><PremiumNotice><PasskeyNotice userId={user.id} eligible={!!user.verified && !!user.mfa_enabled} /></PremiumNotice></OfferNotice></EmailNotice>)}
    {claiming && <VerificationDialog action="claim" onClose={() => setClaiming(false)} />}
  </>;
}
