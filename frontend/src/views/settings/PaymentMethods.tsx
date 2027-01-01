import { useEffect, useState, type ReactNode, type SubmitEvent } from "react";
import { Button, Checkbox, Heading, Modal, Popout, Spinner, Text, TextInput, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { getLocale, t, tx } from "@/i18n";
import { CircleInformationIcon, PaymentTypeGiftCardIcon } from "@/icons";
import { giftBilling, type GiftBilling } from "@/stores/actions/giftRedemption";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { openContentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { timestampFromId } from "@/utils/snowflake";
import { AddPaymentSource } from "@/views/billing/AddPaymentSource";
import { BillingAddressFields } from "@/views/billing/BillingAddressFields";
import { addressValid, savedSourceLayout } from "@/views/billing/billingAddress";
import { currencyOfCountry } from "@/views/billing/currencies";
import { billingError, billingMoney, type PaymentSource } from "@/views/billing/data";
import { PaymentSourceSummary } from "@/views/billing/PaymentSourceSummary";
import { deletePaymentSource, formatExpiration, parseExpiration, readPaymentSource, sortSources, updatePaymentSource, walletBalance } from "@/views/billing/savedSources";
import type { BillingAddress } from "@/views/billing/provider";
import { RedeemGiftCard } from "./RedeemGiftCard";
import { Category, Divider } from "./ui";
import "./purchaseHistory.css";

function StoreCountry({ country }: { country: string }) {
  const name = new Intl.DisplayNames([getLocale()], { type: "region" }).of(country) ?? country;
  return <span className="paymentCountry">{t("e2t1G5", { country: name })}
    <Popout position="top" renderPopout={({ closePopout }) => <div className="paymentCountryPopout" role="dialog" aria-label={t("3pIjBH")}>
      <Text variant="body-sm/normal">{t("21skUa")}</Text>
      <Button size="small" onClick={() => { openContentLink("https://support.discord.com/hc/articles/39799791912087"); closePopout(); }}>{t("PuB1W7")}</Button>
    </div>}>
      <button type="button" className="paymentCountryInfo wc-focus-ring" aria-label={t("PuB1W7")}><CircleInformationIcon size="xs" color="currentColor" /></button>
    </Popout>
  </span>;
}

const savedAddress = ({ billing_address: saved }: PaymentSource): BillingAddress => ({
  name: saved?.name ?? "", line_1: saved?.line_1 ?? "", line_2: saved?.line_2 ?? "", city: saved?.city ?? "",
  state: saved?.state ?? "", postal_code: saved?.postal_code ?? "", country: saved?.country ?? "",
});
const savedExpiration = ({ expires_month: month, expires_year: year }: PaymentSource) =>
  month && year ? `${String(month).padStart(2, "0")}/${String(year).slice(-2).padStart(2, "0")}` : undefined;

interface EditProps { session: PrivatePanelSession; source: PaymentSource; paysNitro: boolean; close(): void; onSaved(source: PaymentSource): void; onDeleted(id: string): void }

function EditPaymentMethod({ session, source, paysNitro, close, onSaved, onDeleted }: EditProps) {
  const [address, setAddress] = useState(() => savedAddress(source));
  const [expiration, setExpiration] = useState(() => savedExpiration(source));
  const [isDefault, setDefault] = useState(source.default === true);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "delete">();
  const [error, setError] = useState("");
  const expires = expiration === undefined ? undefined : parseExpiration(expiration);
  const expired = expiration !== undefined && !expires;
  const run = async (kind: "save" | "delete", action: () => Promise<void>) => {
    setBusy(kind); setError("");
    try { await action(); }
    catch (failure) {
      if (failure instanceof DOMException && failure.name === "AbortError") return;
      setBusy(undefined); setError(billingError(failure));
    }
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!dirty) close();
    else void run("save", async () => onSaved(await updatePaymentSource(session, source.id, { address, expiresMonth: expires?.month, expiresYear: expires?.year, isDefault })));
  };
  const remove = <Button type="button" variant="critical-secondary" disabled={paysNitro || busy === "save"} submitting={busy === "delete"}
    onClick={() => void run("delete", async () => { await deletePaymentSource(session, source.id); onDeleted(source.id); })}>{t("yk5qfb")}</Button>;
  return <form className="paymentEdit" noValidate onSubmit={submit}>
    {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
    <div>
      <PaymentSourceSummary source={source} isDefault={source.default} isForSubscription={paysNitro} showLabels />
      {source.invalid && <Text variant="body-sm/normal" color="text-feedback-critical">{t("3R0U0b")}</Text>}
      <Text variant="body-sm/normal" color="text-muted">{source.type === 2 ? tx("w9WkBl", { paypalURL: "https://www.paypal.com" }) : t("VXndyr")}</Text>
    </div>
    {expiration !== undefined && <section>
      <Text variant="body-sm/normal" color="text-muted">{t("Fo2YP7")}</Text>
      <TextInput className="paymentExpiration" label={t("CeBa/4")} placeholder={t("xeEWQ6")} autoComplete="cc-exp" inputMode="numeric" value={expiration} disabled={!!busy}
        error={dirty && expired ? t("9/zZdl") : undefined} onChange={(value) => { setExpiration(formatExpiration(expiration, value)); setDirty(true); }} />
    </section>}
    <section>
      <Text variant="body-sm/normal" color="text-muted">{t("50Auo2")}</Text>
      <BillingAddressFields address={address} mode="edit" layout={savedSourceLayout(source.type, address.country)} disabled={!!busy}
        onChange={(next) => { setAddress(next); setDirty(true); }} />
    </section>
    <Checkbox checked={isDefault} labelType="secondary" disabled={!!busy} onChange={(value) => { setDefault(value); setDirty(true); }}>{t("nag9Og")}</Checkbox>
    <div className="paymentEditActions">
      {paysNitro ? <Tooltip text={t("v6/z28")}><span>{remove}</span></Tooltip> : remove}
      <div>
        <Button type="button" variant="secondary" disabled={!!busy} onClick={close}>{t("ETE/oC")}</Button>
        <Button type="submit" variant="success" submitting={busy === "save"} disabled={busy === "delete" || expired || !addressValid(address, "edit")}>{t("R3BPH+")}</Button>
      </div>
    </div>
  </form>;
}

function GiftCardRow({ session, source, revision, onRedeem }: { session: PrivatePanelSession; source?: PaymentSource; revision: number; onRedeem(): void }) {
  const stored = useCurrentUser()?.store_country?.country;
  const local = useUserStore((state) => state.countryCode);
  const currency = currencyOfCountry(stored ?? local ?? "US");
  const [balance, setBalance] = useState<{ amount: number; currency: string }>();
  const [failed, setFailed] = useState(false);
  const id = source?.id;
  useEffect(() => {
    if (!id) return;
    let active = true;
    walletBalance(session, id).then((value) => { if (active) { setBalance(value); setFailed(!value); } }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [session, id, revision]);
  const shown = balance ?? (id ? undefined : { amount: 0, currency });
  return <div className="paymentRow">
    {source ? <PaymentSourceSummary source={source} /> : <div className="paymentSourceSummary"><PaymentTypeGiftCardIcon size="lg" aria-hidden />
      <Text tag="span" variant="body-md/semibold" color="text-strong">{t("/FQWfA")}</Text></div>}
    <div className="paymentRowEnd">
      <div className="paymentBalance">{shown ? <Text variant="body-sm/medium">{shown.currency.toUpperCase()} {billingMoney(shown.amount, shown.currency, "narrowSymbol")}</Text>
        : failed ? <Text variant="body-sm/medium">–</Text> : <Spinner type="spinningCircle" aria-label={t("pfChQr")} />}</div>
      <Button size="small" variant="secondary" onClick={onRedeem}>{t("hnRau6")}</Button>
    </div>
  </div>;
}

function RedeemDialog({ session, close, onCredit }: { session: PrivatePanelSession; close(): void; onCredit(): void }) {
  const store = useCurrentUser()?.store_country;
  const [billing, setBilling] = useState<GiftBilling>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (billing || failed) return;
    let active = true;
    giftBilling(session, store).then((value) => { if (active) setBilling(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [session, store, billing, failed]);
  if (billing && !billing.blocked) return <RedeemGiftCard session={session} billing={billing} initial="" close={close} onCredit={onCredit} />;
  return <Modal title={t("26tjwd")} size="small" onClose={close}>
    {billing ? <Text>{t("fev8MQ")}</Text> : failed ? <InlineNotice type="warning" action={{ text: t("w3ND8L"), onClick: () => setFailed(false) }}>{t("fb3n+4")}</InlineNotice>
      : <div className="billingFeedback"><Spinner type="spinningCircle" aria-label={t("pfChQr")} /></div>}
  </Modal>;
}

function AddMethodDialog({ account, close, onSaved }: { account: string; close(): void; onSaved(): void }) {
  const [busy, setBusy] = useState(false);
  return <Modal title={t("CpOiEO")} onClose={close} dismissable={!busy}>
    <AddPaymentSource checkout={{ guildId: null, account }} busy={busy} onBusyChange={setBusy} onCancel={close}
      onSaved={async () => { onSaved(); close(); }} />
  </Modal>;
}

export interface PaymentMethodsProps {
  session: PrivatePanelSession;
  sources?: PaymentSource[] | null;
  nitroSource?: string | null;
  onChange(update: (sources: PaymentSource[]) => PaymentSource[]): void;
  reload(): void;
}

function MethodList({ session, sources, nitroSource, onChange, reload }: PaymentMethodsProps & { sources: PaymentSource[] }) {
  const giftCards = useExperimentBucket("2026-02-gift-cards") === 1;
  const [editing, setEditing] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [credits, setCredits] = useState(0);
  const replace = (source: PaymentSource) => onChange((current) => current.map((row) => row.id === source.id ? source : source.default ? { ...row, default: false } : row));
  const edit = async (id: string) => {
    const source = await readPaymentSource(session, id).catch(() => undefined);
    if (!source) return;
    replace(source);
    setEditing(id);
  };
  const rows: ReactNode[] = [];
  const sorted = sortSources(sources), wallets = sorted.filter((source) => source.type === 19);
  for (const source of sorted) {
    if (source.type === 19) continue;
    const paysNitro = source.id === nitroSource;
    rows.push(editing === source.id ? <EditPaymentMethod key={source.id} session={session} source={source} paysNitro={paysNitro} close={() => setEditing(undefined)}
      onSaved={(saved) => { replace(saved); setEditing(undefined); }}
      onDeleted={(id) => { onChange((current) => current.filter((row) => row.id !== id)); setEditing(undefined); }} />
      : <div key={source.id} className="paymentRow"><PaymentSourceSummary source={source} isDefault={source.default} isForSubscription={paysNitro} showSubtext showLabels />
        <Button size="small" variant="secondary" onClick={() => void edit(source.id)}>{t("bt75uw")}</Button></div>);
  }
  if (giftCards) for (const wallet of wallets.length ? wallets : [undefined]) rows.push(<GiftCardRow key={wallet?.id ?? "gift-card"} session={session} source={wallet}
    revision={credits} onRedeem={() => setRedeeming(true)} />);
  return <div className="paymentMethods">
    {rows}
    {rows.length > 0 && <Divider />}
    <div className="paymentFooter">
      {!sources.length && <div>
        <Text variant="body-sm/normal">{t("aRHpAB")}</Text>
        <Text variant="body-sm/normal" color="text-subtle">{t("o9bOIl")}</Text>
      </div>}
      <Button onClick={() => setAdding(true)}>{t("CpOiEO")}</Button>
    </div>
    {adding && <AddMethodDialog account={session.account} close={() => setAdding(false)} onSaved={reload} />}
    {redeeming && <RedeemDialog session={session} close={() => setRedeeming(false)} onCredit={() => { setCredits(credits + 1); reload(); }} />}
  </div>;
}

const DAY = 86_400_000;
const BUY_GIFT_CARDS = "https://support.discord.com/hc/articles/41159846304279";

function GiftCardBanner({ session, sources }: { session: PrivatePanelSession; sources: PaymentSource[] }) {
  const enabled = useExperimentBucket("2026-10-gift-cards-in-app-marketing") === 1;
  const oldEnough = Date.now() - timestampFromId(session.account) >= 90 * DAY;
  if (!enabled || !oldEnough || sources.some((source) => !source.invalid && source.type)) return null;
  return <div className="paymentGiftBanner">
    <div>
      <div>
        <Heading variant="heading-xl/semibold" color="text-strong">{t("w8gzZb")}</Heading>
        <Text variant="body-md/medium" color="text-subtle">{t("qtKobx")}</Text>
      </div>
      <div className="paymentGiftBannerActions">
        <Button size="small" variant="overlay-primary" onClick={() => openContentLink("https://discord.com/gift-cards")}>{t("6bWeWP")}</Button>
        <Button size="small" variant="overlay-primary" onClick={() => openContentLink(BUY_GIFT_CARDS)}>{t("xYa9Y8")}</Button>
      </div>
    </div>
    <img src={proxied("https://cdn.discordapp.com/assets/content/ee0bcc3ecc6d909365f70b4692752f0ac9c8a2e49c47afac16e7dbd31efe360f.png")} alt="" />
  </div>;
}

export function PaymentMethods(props: PaymentMethodsProps) {
  const country = useCurrentUser()?.store_country?.country;
  const { sources, reload } = props;
  return <Category id="payment-methods" title={t("W26xGQ")} subtitle={country ? <StoreCountry country={country} /> : t("h6V3uK")}>
    {sources ? <><MethodList {...props} sources={sources} /><GiftCardBanner session={props.session} sources={sources} /></>
      : sources === null ? <InlineNotice type="warning" action={{ text: t("w3ND8L"), onClick: reload }}>{t("fb3n+4")}</InlineNotice>
      : <div className="billingFeedback"><Spinner aria-label={t("pfChQr")} /></div>}
  </Category>;
}
