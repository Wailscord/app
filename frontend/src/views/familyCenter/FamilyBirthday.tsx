import { useState } from "react";
import { Modal, Spinner } from "@/components/common";
import { t } from "@/i18n";
import { navigate } from "@/router";
import { fetchFamilyCenter, useFamilyCenter } from "@/stores/familyCenter";
import { BirthdayModal } from "@/views/authentication/BirthdayModal";
import { openSettings } from "@/views/settings/store";
import { FamilyError } from "./shared";

export function FamilyBirthday({ inSettings }: { inSettings: boolean }) {
  const [submitted, setSubmitted] = useState(false);
  const loading = useFamilyCenter((state) => state.loading);
  const close = () => {
    if (inSettings) openSettings("account");
    else navigate("/channels/@me", { replace: true });
  };
  const refresh = () => void fetchFamilyCenter().catch(() => undefined);
  if (submitted) return <Modal className="familyBirthday" title={t("M7mt7m")} size="small" onClose={close}>
    {loading ? <Spinner /> : <FamilyError retry={refresh} />}
  </Modal>;
  return <BirthdayModal className="familyBirthday" title={t("M7mt7m")} subtitle={t("mhUrKS")} onClose={close}
    onSubmitted={() => { setSubmitted(true); refresh(); }} />;
}
