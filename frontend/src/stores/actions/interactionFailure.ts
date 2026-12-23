import { t, type MessageKey } from "@/i18n";
import { getApplication } from "../applications";

const reasons: Record<number, MessageKey> = {
  7: "GyzcrS", 12: "hHGrWz", 13: "hHGrWz", 4: "j29zCr", 5: "j29zCr", 8: "j29zCr", 9: "j29zCr", 11: "4WuFRE", 10: "RvkXdb",
  15: "uGDCcw", 16: "uGDCcw", 18: "WjNAAA", 19: "PtobXW", 20: "PrHIM5",
};
const TIMEOUT = 2;

export function interactionFailure(reason: unknown, applicationId: unknown): string | undefined {
  if (typeof reason !== "number") return;
  if (reason === TIMEOUT) {
    const name = typeof applicationId === "string" ? getApplication(applicationId)?.name : undefined;
    return name ? t("u2D2Uj", { applicationName: name }) : t("vGU8+r");
  }
  return Object.hasOwn(reasons, reason) ? t(reasons[reason]) : undefined;
}
