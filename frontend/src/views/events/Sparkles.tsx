import type { ReactNode } from "react";
import { t } from "@/i18n";
import { assetURL } from "@/utils/cdn";
import "./sparkles.css";

export function Sparkles({ children }: { children: ReactNode }) {
  return <div className="events-sparkles">
    <img src={assetURL("3a6a08a976f34e04.svg")} alt={t("VoB8Oc")} />
    {children}
    <img src={assetURL("30d1720360dd2c40.svg")} alt={t("VoB8Oc")} />
  </div>;
}
