import { useMemo } from "react";
import { t, useLocale } from "@/i18n";

const locales = Object.keys(import.meta.glob("../../../i18n/messages/*.json", { query: "?raw", import: "default" }))
  .map((key) => key.slice(key.lastIndexOf("/") + 1, -5)).filter((code) => code !== "en-GB");

export function useServerLanguages() {
  const locale = useLocale();
  return useMemo(() => locales.map((value) => ({ value, label: value === "en-US" ? t("WKEPHR") :
    new Intl.DisplayNames(value, { type: "language" }).of(value) ?? value })), [locale]);
}
