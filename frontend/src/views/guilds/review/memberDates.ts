import { t } from "@/i18n";

export function since(seconds: number, account = false) {
  if (account && seconds < 86400) return t("JZP2Rs");
  if (seconds < 60) return t("FsBhl/");
  if (seconds < 3600) return t("4d1mgT", { count: Math.floor(seconds / 60) });
  if (seconds < 86400) return t("2wkczD", { count: Math.floor(seconds / 3600) });
  if (seconds < 2592000) return t(account ? "3moSHc" : "ocdS+f", { count: Math.floor(seconds / 86400) });
  if (seconds < 31104000) return t(account ? "0Ddwr1" : "az14+h", { count: Math.floor(seconds / 2592000) });
  return t(account ? "cR7lcs" : "5Gk1ns", { count: Math.floor(seconds / 31104000) });
}
