import { useId, useRef, useState, type SubmitEvent } from "react";
import { Button, Modal, Select, Text, TextInput } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { giftRejection, redeemInventoryCard, type GiftBilling, type WalletCredit } from "@/stores/actions/giftRedemption";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useCurrentUser } from "@/stores/user";
import { billingMoney } from "@/views/billing/data";
import { euroCountries, giftCardPin } from "@/views/billing/giftCards";
import { closeSettings } from "./store";
import { useStreamerMode } from "./streamerMode";

interface Props { session: PrivatePanelSession; initial: string; billing: GiftBilling; close(): void; onCredit(): void }

export function RedeemGiftCard({ session, billing, initial, close, onCredit }: Props) {
  const masked = useStreamerMode((s) => s.enabled);
  const [pin, setPin] = useState(initial);
  const [country, setCountry] = useState("");
  const [postal, setPostal] = useState(billing.postalCode);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credit, setCredit] = useState<WalletCredit>();
  const lock = useRef(false);
  const id = useId();
  const invalidLocation = billing.euro ? !euroCountries.includes(country) : !postal.trim();
  const invalidPin = !giftCardPin(pin);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    setSubmitted(true); setError("");
    if (invalidPin || invalidLocation) return;
    lock.current = true; setBusy(true);
    try {
      const accepted = await redeemInventoryCard(session, billing, pin, postal, country);
      setPin("");
      onCredit();
      if (accepted && Number.isSafeInteger(accepted.amount) && /^[a-z]{3}$/i.test(accepted.currency)) setCredit(accepted);
      else { setBusy(false); setError(t("Sd9D/R")); }
    } catch (reason) {
      setError(reason instanceof DiscordAPIError && (reason.code === 590009 || reason.code === 590011 || reason.status === 429)
        ? giftRejection(reason) : t("EUKPip"));
      lock.current = false; setBusy(false);
    }
  }
  if (credit) return <WalletReceipt credit={credit} close={close} />;
  const names = billing.euro && new Intl.DisplayNames([getLocale()], { type: "region" });
  return <Modal title={t("26tjwd")} size="small" onClose={close} onClosing={() => { if (busy) return false; }} dismissable={!busy}
    subtitle={billing.country ? new Intl.DisplayNames([getLocale()], { type: "region" }).of(billing.country) : undefined}
    footer={<Button fullWidth form={id} type="submit" disabled={!busy && lock.current} submitting={busy}>{t("hnRau6")}</Button>}>
    <form className="inventoryCardForm" id={id} onSubmit={submit}>
      <TextInput label={t("Bn/CZQ")} placeholder={t("dSPkHo")} value={pin} onChange={(v) => { setPin(v); setError(""); }}
        type={masked ? "password" : "text"} disabled={busy} autoComplete="off" spellCheck={false} autoCorrect="off"
        error={submitted && invalidPin ? t("PZDPvQ") : undefined} />
      {names ? <div>
        <Text variant="body-sm/medium">{t("eDdrAD")}</Text>
        <Select aria-label={t("eDdrAD")} placeholder={t("eDdrAD")} value={country} disabled={busy} onChange={(v) => { setCountry(v); setError(""); }}
          options={euroCountries.map((value) => ({ value, label: names.of(value) ?? value }))} />
        {submitted && invalidLocation && <Text color="text-feedback-critical" role="alert">{t("+bm+zE")}</Text>}
      </div> : <TextInput label={t("3jjweL")} placeholder={t("B+/GvM")} value={postal} disabled={busy} onChange={(v) => { setPostal(v); setError(""); }}
        autoComplete="postal-code" error={submitted && invalidLocation ? t("LRlhb1") : undefined} />}
      <Text variant="body-xs/normal" color="text-subtle">{tx("CCVlIb", {
        giftCardTermsUrl: "https://discord.com/terms/gift-card-terms", walletTermsUrl: "https://discord.com/terms/wallet-terms",
      })}</Text>
      {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
    </form>
  </Modal>;
}

function WalletReceipt({ credit, close }: { credit: WalletCredit; close(): void }) {
  const premium = !!useCurrentUser()?.premium_type;
  return <Modal size="small" onClose={close} title={t("Afx5yS", { price: billingMoney(credit.amount, credit.currency) })}
    footer={<><Button variant="secondary" onClick={close}>{t("WAI6xu")}</Button>
      <Button onClick={() => { closeSettings(); navigate(premium ? "/shop" : "/store"); }}>{t(premium ? "9OxfNK" : "8x0jKT")}</Button></>}>
    <div className="inventoryGiftBody">
      <img className="inventoryWalletArt" alt="" src={proxied("https://cdn.discordapp.com/assets/content/1c92f87ed8f6873f46e22c5927ad50b262fab8d6eec56387ed86c682e9d3b040.png")} />
      <Text>{t(premium ? "VJXTzd" : "+fIPjg")}</Text>
    </div>
  </Modal>;
}
