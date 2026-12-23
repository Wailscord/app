import { t } from "@/i18n";
import { UnreadableImage } from "@/utils/imageType";
import { openAlert } from "./alert";

export function imageError(error: unknown): string {
  if (error instanceof UnreadableImage) {
    openAlert({ title: t("0egKg3"), body: t("7PnXqu"), confirmText: t("NX+WJN") });
    return "";
  }
  return error instanceof Error && !(error instanceof DOMException) ? error.message : t("azO1Pe");
}
