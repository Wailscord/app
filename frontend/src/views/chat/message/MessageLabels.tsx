import { t, useLocale } from "@/i18n";

export const LABEL_COMMA = "message-label-comma", LABEL_IMAGE = "message-label-image";

export function MessageLabels() {
  useLocale();
  return <div hidden><span id={LABEL_COMMA}>{t("aAvNCr")}</span><span id={LABEL_IMAGE}>{t("SO93uu")}</span></div>;
}
