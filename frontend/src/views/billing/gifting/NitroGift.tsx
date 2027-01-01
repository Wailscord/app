import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Button, Checkbox, Heading, Modal, Spinner, Text, TextButton } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import { useCountryCode, useCurrentUser } from "@/stores/user";
import { getFriendNickname } from "@/stores/relationship";
import { displayName, userAvatarURL } from "@/utils";
import { GameCommerceGiftDelivery } from "@/views/gameProfile/commerce/Checkout";
import { gameAmountDue, walletPaymentAmount } from "@/views/gameProfile/commerce/data";
import "@/views/gameProfile/commerce/commerce.css";
import { basicSKU, nitroSKU } from "@/views/nitroOrbs/checkout";
import { openSettings } from "@/views/settings/store";
import { taxLine } from "../invoiceItems";
import { CheckoutItem, CheckoutNotice, CheckoutTotal, OrderSummary, type SummaryLine } from "../OrderSummary";
import { NeedsSource, PaymentMethodSelect, payButtonText } from "../PaymentMethodSelect";
import { DeliveryTerms, termsLink } from "../RecurringTerms";
import { AddPaymentSource } from "../AddPaymentSource";
import { useBillingError } from "../BillingNotice";
import { billingMoney, requiresImmediateDelivery } from "../data";
import { GiftArt, giftDuration, GiftOptions, GiftTier, giftTier, GiftTo } from "./GiftOptions";
import { CollectReward, GiftRewardBanner, RewardChoice, SelectedReward, useRewardStep } from "./GiftRewards";
import { giftPlans, GiftPriceChanged, GiftPurchase, giftSourceEnabled, pendingGift, quoteGift,
  giftFailure, type GiftConsent, type GiftPanel, type GiftPlan, type GiftQuote, type Wrapping } from "./giftSale";
import { GiftWishlist } from "./GiftWishlist";
import type { ShopProduct } from "@/stores/actions/shop";
import { planName } from "@/views/nitroSubscription/model";
import "./nitroGift.css";

interface Props {
  panel: GiftPanel; recipient?: User; onClose(): void; onExisting?(): void;
}
function Invoice({ preview, plan, known }: Pick<GiftQuote, "preview" | "plan"> & { known: boolean }) {
  const wallet = walletPaymentAmount(preview);
  const lines: SummaryLine[] = [{ id: "gift", label: known ? giftLabel(plan) : t("LQLxkW", { planName: planName(plan.id) }), amount: preview.subtotal },
    ...(preview.tax_inclusive ? [] : [taxLine(preview)]),
    ...(wallet > 0 ? [{ id: "wallet", kind: "discount" as const, label: t("bdF0KJ"), amount: -wallet }] : [])];
  return <><OrderSummary lines={lines} currency={preview.currency} /><CheckoutTotal label={t("Zxav97")} value={billingMoney(gameAmountDue(preview), preview.currency)} /></>;
}

function giftLabel({ months, sku }: GiftPlan) {
  if (months > 1 && months < 12) return t("PyJC0V", { intervalCount: months });
  return t(sku === nitroSKU ? "8Jt4Dw" : "Z9mu9q", { timeInterval: t(months === 12 ? "Xrg8aC" : "ZnoRKt") });
}

export function giftSaving(plan: GiftPlan, monthly?: GiftPlan) {
  if (!monthly || plan.months < 2 || monthly.currency !== plan.currency) return 0;
  return Math.max(Math.floor((1 - plan.amount / (monthly.amount * plan.months)) * 100), 0);
}

function Review({ quote, reward, monthly, panel, wrap, recipient, busy, onBusy, onQuote, onPay, onAdd, onBack, onClose, error }: {
  quote: GiftQuote; reward?: ShopProduct; monthly?: GiftPlan; panel: GiftPanel; wrap: Wrapping; recipient?: User; busy: boolean; onBusy(value: boolean): void;
  onQuote(value: GiftQuote): void; onPay(consent: GiftConsent): void; onAdd(): void; onBack(): void; onClose(): void; error: ReactNode;
}) {
  const country = useCountryCode();
  const statutory = useExperimentBucket("2026-12-eea-uk-immediate-delivery-checkbox") === 1;
  const delivery = requiresImmediateDelivery(country, statutory);
  const [immediate, setImmediate] = useState(false);
  const [failure, setFailure, failureContent] = useBillingError(undefined, onClose);
  const { plan, source, sources, applyWallet, wallet, preview } = quote;
  const savingsPercent = giftSaving(plan, monthly);
  const valid = !gameAmountDue(preview) || !!source && giftSourceEnabled(preview, source.id);
  const enabled = valid && (!delivery || immediate), button = payButtonText(t("ouo4FK"), preview.checkout_context?.payment_sources, source?.id);
  const changing = useRef(false);
  async function change(id?: string, balance = applyWallet) {
    if (changing.current || busy) return;
    changing.current = true; onBusy(true); setImmediate(false); setFailure(null);
    try { onQuote(await quoteGift(panel, plan, id, balance)); }
    catch (reason) { setFailure(giftFailure(reason)); }
    finally { changing.current = false; onBusy(false); }
  }
  return <>
    <CheckoutItem label={giftLabel(plan)} description={recipient ? undefined : t("3wsYeI")} graphic={<GiftArt style={wrap.style} selected />}
      target={recipient && tx("2PiTTi", { username: recipient.username, nickname: getFriendNickname(recipient.id) ?? displayName(recipient),
        avatar: <Avatar key="avatar" className="checkoutAvatar" src={userAvatarURL(recipient)} size={16} aria-hidden />, $b: (children, key) => <b key={key}>{children}</b> })}
      price={billingMoney(plan.amount, plan.currency)} priceNote={savingsPercent > 0 && monthly ? billingMoney(monthly.amount * plan.months, plan.currency) : undefined} noteCrossed
      note={wrap.message} />
    {reward ? <SelectedReward product={reward} /> : savingsPercent > 0 && <CheckoutNotice>{plan.months === 12 ? t("7sYIBL", { savingsPercent }) : t("uCXulJ", { savingsPercent, intervalCount: plan.months })}</CheckoutNotice>}
    <PaymentMethodSelect sources={sources} contexts={preview.checkout_context?.payment_sources} value={source?.id} disabled={busy} offerPix onChange={(id) => void change(id)} onAdd={onAdd} />
    {!valid && <p role="alert">{t("Tdb5qb")}</p>}
    {wallet && wallet.balance > 0 && <Checkbox disabled={busy} checked={applyWallet} onChange={(apply) => void change(source?.id, apply)}
      description={t("9Nb9Bz", { amount: billingMoney(wallet.balance, wallet.currency) })}>{t("febr+T")}</Checkbox>}
    <Invoice preview={preview} plan={plan} known={!!recipient} />
    <div className="giftTerms">
      {delivery && <DeliveryTerms accepted={immediate} disabled={busy} statutoryRefund={statutory} onChange={setImmediate} />}
      <p>{tx("P5KfYx", { purchaseButtonText: button, paidServicesTermsUrl: "https://discord.com/terms/paid-services-terms", $link: termsLink })}</p>
      {source?.type === 7 && <p>{t("kj9VLI")}</p>}
    </div>
    {(failure || error) && <div role="alert">{failure ? failureContent : error}</div>}
    <div className="giftButtons"><Button variant="secondary" disabled={busy} onClick={onBack}>{t("13/7kX")}</Button>
      <NeedsSource missing={!valid}><Button disabled={!enabled || busy} submitting={busy && !changing.current} onClick={() => {
        if (enabled) onPay({ immediate, statutory });
      }}>{button}</Button></NeedsSource></div>
  </>;
}

export function giftThanks({ months, sku }: Pick<GiftPlan, "months" | "sku">, sent: boolean) {
  const year = months === 12;
  const key = year ? sent ? "p0pZXP" : "bXqk3o" : sent ? "4ZJ+7Z" : "P+z55d";
  return t(key, { intervalCount: year ? 1 : months, skuName: giftTier(sku) });
}

interface ReceiptProps {
  purchase: GiftPurchase; panel: GiftPanel; recipient?: User; title: string; busy: boolean; onBusy(value: boolean): void; refresh(): void;
  onClose(): void; inventory(): void; sent: boolean; onSent(): void; failed: boolean; onFailed(failed: boolean): void; error: ReactNode;
}

function Delivered({ purchase, code, panel, recipient, title, onBusy, onClose, sent, onSent, failed, onFailed }: ReceiptProps & { code: string }) {
  return <div className="giftConfirmation">
    <GiftArt style={purchase.style} selected size={110} />
    <Heading variant="heading-lg/semibold">{title}</Heading>
    {sent && recipient && <div className="giftConfirmationRecipient"><Avatar src={userAvatarURL(recipient)} size={24} aria-hidden />
      <Text variant="heading-lg/semibold" color="text-strong">{getFriendNickname(recipient.id) ?? displayName(recipient)}</Text></div>}
    <p role={failed ? "alert" : undefined}>{failed ? t("qB8aya") : giftThanks(purchase.plan, sent)}</p>
    {!sent && <GameCommerceGiftDelivery onFailed={onFailed} target={panel} giftCode={code} onBusyChange={onBusy} onClose={recipient ? onSent : onClose} />}
    {purchase.rewardSkuId && <CollectReward skuId={purchase.rewardSkuId} />}
  </div>;
}

function Receipt(props: ReceiptProps) {
  const { purchase, panel, recipient, busy, refresh, onClose, inventory, error } = props;
  return <>
    {purchase.matches(panel) && (purchase.state === "pending" ? <>
      <div className="giftReviewHeading"><GiftArt style={purchase.style} selected size={110} />
        <strong>{giftTier(purchase.plan.sku)} - {giftDuration(purchase.plan)}</strong></div>
      <div role="status">{t("y7F0Re")}</div><Invoice preview={purchase.preview} plan={purchase.plan} known={!!recipient} />
      {purchase.canCheck && <Button submitting={busy} onClick={refresh}>{t("wzzjk9")}</Button>}</> :
      purchase.code && <Delivered {...props} code={purchase.code} />)}
    {error && <div role="alert">{error}</div>}
    <div className="giftButtons"><TextButton disabled={busy} onClick={inventory}>{t("jcSP+g")}</TextButton>
      <Button disabled={busy} onClick={onClose}>{t("cpT0Cq")}</Button></div>
  </>;
}

function useCatalog(panel: GiftPanel, enabled: boolean) {
  const [plans, setPlans] = useState<GiftPlan[][]>();
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Error>();
  useEffect(() => {
    if (!enabled || plans) return;
    let mounted = true;
    void Promise.all([giftPlans(panel, nitroSKU), giftPlans(panel, basicSKU)]).then((groups) => {
      if (!mounted) return;
      if (groups.some((rows) => rows.length)) setPlans(groups.filter((rows) => rows.length));
      else setFailure(new Error(t("N65ZrW")));
    }, (reason) => { if (mounted) setFailure(giftFailure(reason)); });
    return () => { mounted = false; };
  }, [panel, attempt, enabled, plans]);
  return { plans, failure, retry: () => { setFailure(undefined); setAttempt(attempt + 1); } };
}

function stepTitle(known: boolean, adding: boolean, review: boolean, plan?: GiftPlan) {
  if (known && (adding || review || plan)) return t(adding ? "vHqbJE" : review ? "wKaVLC" : plan?.sku === basicSKU ? "rk4Uu8" : "7YWj6+");
  if (adding) return t("CpOiEO");
  if (review) return t("Whxhpm");
  return plan ? `${giftTier(plan.sku)} - ${t("u95Dt4")}` : t("wg/30i");
}

export default function NitroGift({ panel, recipient, onClose, onExisting }: Props) {
  const [selected, setSelected] = useState<GiftPlan>();
  const [wrap, setWrap] = useState<Wrapping>({ style: 4 });
  const [quote, setQuote] = useState<GiftQuote>();
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, onClose);
  const [purchase, setPurchase] = useState(() => pendingGift(panel));
  const [sent, setSent] = useState(false), [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const account = useCurrentUser();
  const verified = !!account?.verified;
  const { plans, failure, retry } = useCatalog(panel, verified && !purchase);
  const { rewards, reward, choosing, start: chooseReward, leave } = useRewardStep(verified && !purchase, selected, wrap, setWrap);

  function inventory() { onClose(); openSettings("gift-inventory"); }
  function update(value: GiftQuote) { setQuote(value); setError(null); setAdding(false); setVersion((n) => n + 1); }
  async function review() {
    if (!selected || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try { update(await quoteGift(panel, selected)); }
    catch (reason) { setError(giftFailure(reason)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function pay(consent?: GiftConsent) {
    if (lock.current) return;
    const sale = purchase ?? (quote && new GiftPurchase(panel, quote, { ...wrap, rewardSkuId: reward?.sku_id }));
    if (!sale) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      if (purchase) await sale.check(panel);
      else if (consent) await sale.submit(panel, consent);
    } catch (reason) {
      if (reason instanceof GiftPriceChanged) update(reason.quote);
      setError(giftFailure(reason));
    } finally {
      setPurchase(sale.state === "review" ? pendingGift(panel) : sale);
      setVersion((n) => n + 1);
      lock.current = false; setBusy(false);
    }
  }
  const close = () => { if (!busy && !lock.current) onClose(); };
  const pending = purchase && purchase.state !== "complete";
  const title = purchase ? t(pending ? "TfxqUO" : failed ? "d1lrmU" : sent ? "zOmK9N" : purchase.code ? "/s1xR7" : "eJU906") : stepTitle(!!recipient, adding, !!quote, selected);
  const start = !purchase && !selected;
  const delivered = !!purchase?.code && !pending && purchase.matches(panel);
  const matching = !purchase || purchase.matches(panel);
  const options = plans?.find(([plan]) => plan.sku === selected?.sku), monthly = options?.find((plan) => plan.months === 1);
  const percentOff = quote && !purchase && !adding ? giftSaving(quote.plan, monthly) : 0;
  return <Modal key={purchase ? "receipt" : adding ? "add" : quote ? "review" : selected ? "plan" : "start"} aria-label={delivered ? title : undefined} title={delivered ? undefined : percentOff > 0 ? <span className="checkoutTitle">{title}<span>{t("Mi5BH/", { percentOff })}</span></span> : title}
    size={start ? "large" : "medium"} dismissable={!busy} onClose={close} className="nitroGiftModal">
    <div className="nitroGiftBody">
      {recipient && matching && !delivered && !(quote && !purchase && !adding) && <GiftTo user={recipient} sent={sent} />}
      {purchase ? <Receipt title={title} purchase={purchase} panel={panel} recipient={recipient} busy={busy} onBusy={setBusy} refresh={() => void pay()}
        onClose={close} inventory={inventory} sent={sent} onSent={() => setSent(true)} failed={failed} onFailed={setFailed} error={errorContent} /> :
        !verified ? <p role="alert">{t("0LgOKH")}</p> : quote ? adding ?
        <AddPaymentSource checkout={{ guildId: null, account: panel.account }} busy={busy} onBusyChange={setBusy} onCancel={() => setAdding(false)}
          onSaved={async (source) => update(await quoteGift(panel, quote.plan, source.type === 19 ? quote.source?.id : source.id, source.type === 19))} /> :
        <Review key={version} reward={reward} monthly={monthly} panel={panel} wrap={wrap} recipient={recipient} quote={quote} busy={busy} onBusy={setBusy} onQuote={update} onPay={(consent) => void pay(consent)}
          onClose={close} onAdd={() => { setError(null); setAdding(true); }} onBack={() => { setError(null); setQuote(undefined); }} error={errorContent} /> :
        choosing ? <RewardChoice rewards={rewards} value={wrap.rewardSkuId} onChange={(rewardSkuId) => setWrap({ ...wrap, rewardSkuId })}
          onBack={() => { setError(null); leave(); }} onNext={() => void review()} busy={busy} error={error && errorContent} /> :
        selected && options ? <>
          <GiftRewardBanner rewards={rewards} />
          <GiftOptions plans={options} selected={selected} select={setSelected} channelId={panel.channelId}
            recipient={recipient} value={wrap} change={setWrap} busy={busy} />
          {error && <div role="alert">{errorContent}</div>}
          <div className="giftButtons"><Button variant="secondary" disabled={busy} onClick={() => { setError(null); setSelected(undefined); }}>{t("13/7kX")}</Button>
            <Button submitting={busy} onClick={() => rewards.length ? chooseReward() : void review()}>{t("3PatSz")}</Button></div>
        </> : <>
          {plans ? <div className="giftTiers">{plans.map((rows) => <GiftTier key={rows[0].sku} plans={rows} onSelect={() => setSelected(rows[0])} />)}</div> :
            failure ? <div role="alert">{failure.message}<TextButton onClick={retry}>{t("w3ND8L")}</TextButton></div> :
              <Spinner aria-label={t("pfChQr")} />}
          {recipient && plans?.[0]?.[0].sku === nitroSKU && <GiftWishlist recipient={recipient} onNitro={() => setSelected(plans[0][0])} onClose={close} />}
        </>}
      {start && <div className="giftButtons">{recipient && onExisting && <TextButton onClick={onExisting}>{t("qS+yMo")}</TextButton>}
        <TextButton onClick={inventory}>{t("jcSP+g")}</TextButton></div>}
    </div>
  </Modal>;
}
