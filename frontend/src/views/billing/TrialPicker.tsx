import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Anchor, Button, Modal, Spinner } from "@/components/common";
import { t, tx } from "@/i18n";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { referralHelp, trialAllowance, type Allowance } from "@/stores/actions/referrals";

export const trialLinks = { helpdeskArticle: referralHelp, $link: (children: ReactNode, key: string) => <Anchor key={key} href={referralHelp}>{children}</Anchor> };
const Picker = lazy(() => import("./SharePicker").then(({ SharePicker }) => ({ default: SharePicker })));

export function TrialPicker({ current, close, classic = false }: { current(): boolean; close(): void; classic?: boolean }) {
  const [review, setReview] = useState<{ session: PrivatePanelSession; allowance: Allowance } | null>();
  useEffect(() => {
    let mounted = true;
    const session = privatePanelSession(() => mounted && current());
    void trialAllowance(session).then((allowance) => {
      if (mounted) setReview({ session, allowance });
    }, () => { if (mounted) setReview(null); });
    return () => { mounted = false; };
  }, [current]);
  if (review === null && classic) return <Modal title={t("a9HOKg")} onClose={close} footer={<Button fullWidth onClick={close}>{t("wpSqAW")}</Button>}><p role="alert">{t("JjjeZb")}</p></Modal>;
  if (review === null) return <Modal title={t("lcuio4")} onClose={close}><p role="alert">{t("x09+CD")}</p></Modal>;
  const loading = <Modal aria-label={t("pfChQr")} onClose={close}><Spinner /></Modal>;
  if (!review) return loading;
  if (!review.allowance.hasFriends && !review.allowance.recipients.size) {
    return <Modal title={t("2YigPp")} onClose={close} subtitle={tx("OOCbz8", trialLinks)} />;
  }
  return <Suspense fallback={loading}><Picker {...review} classic={classic} close={close} refresh={close} /></Suspense>;
}
