import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";

export function showCloseError(code: number, message?: string) {
  showToast([t("hbiAO6", { code }), message].filter(Boolean).join(": "), { kind: "error" });
}
