import type { CurrentUser } from "@/discord/types";
import { getLocale, t, type MessageKey } from "@/i18n";

export type NitroPlan = keyof typeof planNames | "subscriber" | null;

export function currentNitroPlan(user: Pick<CurrentUser, "premium_type" | "premium"> | undefined): NitroPlan {
  switch (user?.premium_type) {
    case 0: return null;
    case 1: return "classic";
    case 2: return "nitro";
    case 3: return "basic";
    default: return user?.premium || user?.premium_type ? "subscriber" : null;
  }
}

export const planNames = { basic: "UbWtn5", nitro: "Ipxkog", classic: "FSOz78" } as const;

export const plans = [
  { id: "basic", features: ["KjrZ8Z", "Zs49/V", "Uukj4o", "DmfiwT", "9kRJS8", "svn/YX"] },
  { id: "nitro", features: ["kpMomJ", "3BtVbk", "W180bY", "cdfuUU", "zTk8Ul"] },
] as const;

interface Feature {
  label: MessageKey;
  basic?: boolean;
  details?: MessageKey;
  values?: Record<string, string | number>;
  uploads?: boolean;
}

export function comparisonGroups(): { title: MessageKey; rows: Feature[] }[] {
  return [
    { title: "Ij3Zmv", rows: [
      { label: "svn/YX", basic: true, details: "oD6CRr" },
      { label: "ID5B6Z", details: "Mt3U1W" },
      { label: "PBUrx/", details: "liQKJR" },
      { label: "OLtTrt", details: "di/pXR" },
    ] },
    { title: "Wme3nX", rows: [
      { label: "LrUABv", basic: true, details: "DRMecB" },
      { label: "DmfiwT", basic: true, details: "HGCLZX" },
      { label: "Uukj4o", basic: true, details: "1uPk1Z" },
      { label: "NIKDqG", details: "czj2aa" },
      { label: "5OAKhw", details: "HKWdjj" },
    ] },
    { title: "6b3ydG", rows: [
      { label: "ufhQC+", uploads: true },
      { label: "qQxxVc", basic: true, details: "aUSRMa" },
      { label: "9kRJS8", basic: true, details: "WkUWzx" },
      { label: "5BJqNF", details: "eCZkAI" },
      { label: "VwxlMw", details: "7WwAXh" },
      { label: "nyhDpw", values: { numBoosts: 2, percentageOff: new Intl.NumberFormat(getLocale(), { style: "percent" }).format(0.3) }, details: "GwnFO5" },
      { label: "93xPy3" },
      { label: "IzrZHz" },
      { label: "Rj1Qys", details: "JzAmJc" },
      { label: "8crdzJ", values: { maxChars: 4000 } },
      { label: "il8+nC" },
    ] },
  ];
}

export function planStatus(plan: NitroPlan) {
  if (!plan) return null;
  if (plan === "subscriber") return t("XvAuMo");
  return `${t("fHIpOY")}: ${t(planNames[plan])}`;
}
