import { useEffect } from "react";
import { Anchor, Button, Modal } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { isManualAgeReviewCurrent, requestManualAgeReview, type ManualAgeReview } from "@/stores/actions/manualAgeReview";
import { refreshed } from "@/stores/copyRefresh";
import { useFamilyCenter } from "@/stores/familyCenter";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { VerificationFrame } from "./VerificationFrame";

export async function openManualAgeReview() {
  const { epoch } = useFamilyCenter.getState();
  try {
    const review = await requestManualAgeReview();
    if (review && epoch === useFamilyCenter.getState().epoch && isManualAgeReviewCurrent(review)) {
      openModal((close) => <Review review={review} epoch={epoch} onClose={close} />);
    }
  } catch {
    if (epoch === useFamilyCenter.getState().epoch) showToast(t(refreshed("c6kn6F", "IK9rxE")), { kind: "error" });
  }
}

function Review({ review, epoch, onClose }: { review: ManualAgeReview; epoch: number; onClose(): void }) {
  const session = useFamilyCenter((s) => s.epoch);
  const user = useCurrentUser();
  const auth = useUserStore((s) => s.authSession);
  const current = session === epoch && auth && user && isManualAgeReviewCurrent(review);
  useEffect(() => { if (!current) onClose(); }, [current, onClose]);
  if (!current) return null;
  if (review.kind === "webview") return <VerificationFrame epoch={epoch} url={review.url} onClose={onClose} />;
  const pending = review.kind === "submitted";
  const subtitle = pending ? t("14Fje3") : tx(review.passed ? "2+f8w1" : "UIbYzl", {
    teenAgeRange: review.ageRange,
    contentAndSettingsHook: (children, key) => <Anchor key={key} href={`https://support.discord.com/hc/articles/${t("agiNYw")}`}>{children}</Anchor>,
  });
  return <Modal className="familyManualReview" title={t(pending ? "CNm4w6" : "AA3xYb")} subtitle={subtitle} size="small" onClose={onClose}
    footer={<Button onClick={onClose}>{t("NX+WJN")}</Button>} />;
}

export function ManualReviewFallback({ epoch, onClose }: { epoch: number; onClose(): void }) {
  function request() {
    if (epoch !== useFamilyCenter.getState().epoch) return;
    onClose();
    void openManualAgeReview();
  }
  return <Modal className="familyManualReview" title={t("+c5sxg")} subtitle={t("RFLH++")} size="medium" onClose={onClose} footer={<>
    <Button variant="secondary" onClick={request}>{t("Z61nkt")}</Button>
    <Button onClick={onClose}>{t("NX+WJN")}</Button>
  </>} />;
}
