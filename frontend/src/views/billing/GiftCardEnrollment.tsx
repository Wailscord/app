import { useState } from "react";
import { Button, Select, Text, TextInput } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { getLocale, t, tx } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { billingAccess, billingError, billingSessionId, type PaymentSource } from "./data";
import { PaymentEnrollmentPending } from "./enrollment";
import { euroCountries, giftCardBody } from "./giftCards";

export class GiftCardRedemption {
  readonly sessionId = billingSessionId();
  private redeemed = false;
  private source: PaymentSource | undefined;
  private saving: Promise<PaymentSource> | undefined;
  constructor(private readonly guildId: string | null, private readonly account: string) {}
  save(pin: string, postalCode: string, country: string, isEuro: boolean): Promise<PaymentSource> {
    billingAccess(this.guildId, this.account, this.sessionId);
    if (this.source) return Promise.resolve(this.source);
    this.saving ??= this.redeem(pin, postalCode, country, isEuro).finally(() => { this.saving = undefined; });
    return this.saving;
  }
  private async redeem(pin: string, postalCode: string, country: string, isEuro: boolean): Promise<PaymentSource> {
    if (!this.redeemed) {
      const body = giftCardBody(pin, postalCode, country, isEuro);
      await api("POST", "/billing/gift-card/redeem", body, undefined, undefined, undefined,
        () => { billingAccess(this.guildId, this.account, this.sessionId); });
      billingAccess(this.guildId, this.account, this.sessionId);
      this.redeemed = true;
    }
    const sources = await api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources");
    billingAccess(this.guildId, this.account, this.sessionId);
    const source = sources.find((source) => source.type === 19 && !source.invalid);
    if (!source) throw new PaymentEnrollmentPending();
    this.source = source;
    return source;
  }
}

export function GiftCardEnrollment({ checkout, storeCountry, busy, onBusyChange, onSaved, onCancel }: {
  checkout: { guildId: string | null; account: string }; storeCountry: string | null; busy: boolean;
  onBusyChange(value: boolean): void; onSaved(source: PaymentSource): Promise<void>; onCancel(): void;
}) {
  const [redemption] = useState(() => new GiftCardRedemption(checkout.guildId, checkout.account));
  const [pin, setPin] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState(storeCountry ?? "");
  const [error, setError] = useState("");
  const isEuro = euroCountries.includes(storeCountry ?? "");
  const names = new Intl.DisplayNames([getLocale()], { type: "region" });
  return <form className="billingEnrollment" onSubmit={async (event) => {
    event.preventDefault();
    if (busy) return;
    onBusyChange(true); setError("");
    try {
      const source = await redemption.save(pin, postalCode, country, isEuro);
      await onSaved(source);
      billingAccess(checkout.guildId, checkout.account, redemption.sessionId);
    } catch (error) { setError(billingError(error)); }
    finally { onBusyChange(false); }
  }}>
    <h3>{t("26tjwd")}</h3>
    {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
    <TextInput label={t("Bn/CZQ")} placeholder={t("dSPkHo")} value={pin} onChange={setPin} required disabled={busy} autoComplete="off" />
    {isEuro ? <label>{t("eDdrAD")}<Select aria-label={t("eDdrAD")} placeholder={t("eDdrAD")} value={country} disabled={busy} onChange={setCountry}
      options={euroCountries.map((value) => ({ value, label: names.of(value) ?? value }))} /></label> :
      <TextInput label={t("3jjweL")} placeholder={t("B+/GvM")} value={postalCode} onChange={setPostalCode} required disabled={busy} autoComplete="postal-code" />}
    <Text variant="body-xs/normal" color="text-muted">{tx("CCVlIb", { giftCardTermsUrl: "https://discord.com/terms/gift-card-terms", walletTermsUrl: "https://discord.com/terms/wallet-terms" })}</Text>
    <div className="billingButtons"><Button variant="secondary" onClick={onCancel} disabled={busy}>{t("4gTnU0")}</Button>
      <Button type="submit" submitting={busy}>{t("hnRau6")}</Button></div>
  </form>;
}
