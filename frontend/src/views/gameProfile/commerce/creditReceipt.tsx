import { useEffect, useState, type ReactNode } from "react";
import { Anchor, Button } from "@/components/common";
import { t, tx } from "@/i18n";
import { navigate } from "@/router";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { getCurrentUserId } from "@/stores/user";
import { creditHours } from "@/views/guildSpace/boosts/manageData";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { openSettings } from "@/views/settings";
import { loadNitroCredits, partialNitro } from "@/views/settings/nitroCreditData";

const orbBadge = "1342211853484429445";
const creditHelp = "https://support.discord.com/hc/articles/26362805097623";
export interface SpecialReceipt { title: string; text: ReactNode; actions: ReactNode }
interface Credit { stored: boolean; active: boolean; end: number }

function creditText(hours: number, { stored, active, end }: Credit): ReactNode {
  const values = { duration: t("Cz1G97", { days: Math.max(1, Math.round(hours / 24)) }), expirationDate: new Date(end),
    $link: (children: ReactNode, key: string) => <Anchor key={key} href={creditHelp}>{children}</Anchor> };
  return !stored ? tx("bhLChO", values) : active ? t("fBmhE9") : tx("1ZBX4E", values);
}

export function useSpecialReceipt(sku: string | undefined, onClose: () => void): SpecialReceipt | "loading" | undefined {
  const hours = sku ? creditHours[sku] : undefined;
  const [credit, setCredit] = useState<Credit>();
  useEffect(() => {
    if (!hours) return;
    let mounted = true;
    loadNitroCredits(privatePanelSession(() => mounted)).then((rows) => {
      const { active, end, currentEnd } = partialNitro(rows, undefined);
      if (mounted) setCredit({ stored: rows.some((row) => row.sku_id === sku), active, end: currentEnd ?? end });
    }, () => { if (mounted) setCredit({ stored: true, active: false, end: Date.now() }); });
    return () => { mounted = false; };
  }, [hours, sku]);
  if (sku === orbBadge) return { title: t("nvaTQq"), text: t("UnPGii"), actions: <>
    <Button variant="secondary" onClick={() => { onClose(); navigate("/quest-home"); }}>{t("H57f41")}</Button>
    <Button onClick={() => { onClose(); const id = getCurrentUserId(); if (id) openUserProfileModal(id); }}>{t("yfwZuy")}</Button>
  </> };
  if (!hours) return;
  if (!credit) return "loading";
  return { title: t(credit.stored ? "g5W1g8" : "t0xkSB"), text: creditText(hours, credit), actions: <>
    <Button variant="secondary" onClick={onClose}>{t("cpT0Cq")}</Button>
    {credit.stored ? <Button onClick={() => { onClose(); openSettings("subscriptions"); }}>{t("Jr6N+s")}</Button> :
      <Button onClick={() => { onClose(); navigate("/store"); }}>{t("ERKK6v")}</Button>}
  </> };
}
