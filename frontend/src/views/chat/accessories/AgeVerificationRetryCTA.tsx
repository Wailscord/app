import { Button } from "@/components/common";
import { t } from "@/i18n";
import { ageGroupControls } from "@/stores/actions/ageGroup";
import { useMessage } from "@/stores/message";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { openModal } from "@/views/menus/shared";
import { ageVerificationNotification } from "./ageVerificationNotification";
import { useOfficialNotice } from "./useOfficialNotice";
import { useExperimentBucket } from "@/stores";
import { manualAgeReviewExperiment } from "@/stores/actions/manualAgeReview";
import { openManualAgeReview } from "@/views/familyCenter/ManualAgeReview";

function ManualReviewAction({ disabled, eligible }: { disabled: boolean; eligible(): boolean }) {
  if (useExperimentBucket(manualAgeReviewExperiment) !== 1) return null;
  return <Button variant="secondary" disabled={disabled} onClick={() => {
    if (eligible()) void openManualAgeReview();
  }}>{t("Z61nkt")}</Button>;
}

export function AgeVerificationRetryCTA({ channelId, messageId }: { channelId: string; messageId: string }) {
  const message = useMessage(channelId, messageId);
  const user = useCurrentUser();
  const source = useOfficialNotice(message);
  const notice = ageVerificationNotification(message);
  if (!source || !notice?.ctas?.includes("retry") || !user) return null;
  const adult = ageGroupControls(user.age_verification_status, 0, false).group === "adult";
  const unconfirmed = notice.contentType === "tns_set_unconfirmed" || notice.contentType === "tns_set_unconfirmed_fraud";
  function eligible(manual = false) {
    const current = getCurrentUser();
    if (!source?.current() || !current || current.id !== user?.id ||
      ageGroupControls(current.age_verification_status, 0, false).group === "adult") return false;
    const ctas = ageVerificationNotification(message)?.ctas;
    return !!ctas?.includes("retry") && (!manual || ctas.includes("request_manual_review"));
  }
  return <div className="ageVerificationCTA">
    <Button disabled={adult} onClick={() => {
      if (eligible()) openModal((close) => <AgeVerification onClose={close} />);
    }}>{t(unconfirmed ? "DVywUB" : "/nicWo")}</Button>
    {notice.ctas.includes("request_manual_review") && <ManualReviewAction disabled={adult} eligible={() => eligible(true)} />}
  </div>;
}
