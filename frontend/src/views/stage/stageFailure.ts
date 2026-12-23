import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";

export function stageFailure(error: unknown) {
  if (error instanceof DOMException && error.name === "AbortError") return;
  showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
}
