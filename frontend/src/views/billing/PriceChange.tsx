import type { ReactNode } from "react";
import { Anchor, Button, Modal } from "@/components/common";
import { t, tx } from "@/i18n";
import { billingMoney } from "./data";

export function PriceChange({ price, busy, pending, error, onConfirm, onClose }: {
  price: { total: number; currency: string }; busy: boolean; pending?: boolean; error?: ReactNode; onConfirm(): void; onClose(): void;
}) {
  return <Modal size="small" title={t("eZFTbu")} subtitle={tx("oZBduD", { newCurrencyAndPrice: billingMoney(price.total, price.currency),
    helpCenterLink: "https://support.discord.com/hc/articles/4407269525911", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}
    notice={error ? { message: error } : null} onClose={onClose} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={onClose}>{t(pending ? "cpT0Cq" : "gm1Vej")}</Button>
      <Button submitting={busy} onClick={onConfirm}>{t(pending ? "w3ND8L" : "p89ACt")}</Button>
    </>} />;
}
