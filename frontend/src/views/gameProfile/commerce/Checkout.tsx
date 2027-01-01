import { useEffect, useRef, useState } from "react";
import { Anchor, Avatar, Button, Checkbox, CopyButton, Heading, Modal, Select, Spinner, Text, TextBadge, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx, type MessageKey } from "@/i18n";
import { storeAssetURL, userAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { canApplyShopProduct, Kind, type ShopProduct } from "@/stores/actions/shop";
import { PromotionTag } from "@/screens/AppShell/PromotionTag";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { openSettings } from "@/views/settings";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { DiscordAPIError, sendMessage } from "@/stores/actions/messages";
import { billingError, billingMoney, billingSessionId } from "@/views/billing/data";
import { useBillingError } from "@/views/billing/BillingNotice";
import type { GiftPanel } from "@/views/billing/gifting/giftSale";
import type { ActivityPayment } from "@/views/billing/activityPayment";
import { getCurrentUserId, getUser, useCurrentUser, useUserStore } from "@/stores/user";
import { getDMChannelId } from "@/stores/channel";
import { getFriendNickname, isBlockedOrIgnored, isFriend, useRelationships } from "@/stores/relationship";
import { openPrivateChannel } from "@/stores/actions/misc";
import { createNonce } from "@/utils/snowflake";
import { useGameApplicationCommands, type GameApplicationCommands } from "@/stores/gameApplications";
import { CheckmarkSmallIcon, ExperimentalGameControllerLinkIcon, NitroWheelIcon, OrbsIcon, TagIcon, WindowLaunchIcon } from "@/icons";
import { on } from "@/stores/dispatcher";
import { taxLine } from "@/views/billing/invoiceItems";
import { CheckoutItem, CheckoutTotal, OrderSummary, type SummaryLine } from "@/views/billing/OrderSummary";
import { NeedsSource, PaymentMethodSelect, payButtonText } from "@/views/billing/PaymentMethodSelect";
import { AddPaymentSource } from "@/views/billing/AddPaymentSource";
import { GamePriceChanged, GamePurchaseTransaction, commerceAccount, gameAmountDue, guardCheckout, pendingGamePurchase, prepareGameCheckout, selectGameCurrency, selectGamePayment, selectGameWallet, walletPaymentAmount, type GameCheckout, type GiftDelivery } from "./data";
import { loadCommerceListing, refreshCommerceEntitlements, useCommerceStore } from "./store";
import { GameCommercePurchaseLegal, useCommerceImmediateDelivery, useCommercePlatforms } from "./Legal";
import { nitroPrice, regularPrice, shopDiscountSource } from "@/stores/shopOffers";
import { checkoutNotice, checkoutOffer, collectedCopy, laterOffer, sequencedLabel, useShopPromotion } from "@/stores/shopPromotions";
import { getPublicActivity } from "@/stores/applications";
import { useDeveloperShelfFailed } from "@/stores/developerShelf";
import { useCheckoutTestMode } from "./useCheckoutTestMode";
import { useSpecialReceipt } from "./creditReceipt";
import { useGameReviewEligibility } from "./eligibility";
import { ProductBanner, ServerReceipt } from "@/views/serverShop/ProductBenefits";

interface GameCommerceCheckoutProps {
  giftRecipientId?: string; delivery?: GiftDelivery; activity?: ActivityPayment;
  applicationId: string; skuId: string; gift: boolean; catalog?: GameCheckout["catalog"]; product?: ShopProduct; onUse?: () => Promise<void>; onCompleted?: (purchase: GamePurchaseTransaction) => void | Promise<void>; onClose: () => void;
}
export function GameCommerceCheckout({ applicationId, skuId, gift, giftRecipientId, delivery, catalog, product, onUse, onCompleted, onClose, activity }: GameCommerceCheckoutProps) {
  const [checkout, setCheckout] = useState<GameCheckout>();
  useCheckoutTestMode(checkout, onClose);
  const transaction = useRef<GamePurchaseTransaction | null>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [, setRevision] = useState(0);
  const [unreachable, setUnreachable] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, onClose, (checkout?.preview.checkout_context?.allowed_currencies?.length ?? 0) > 1);
  const [immediate, setImmediate] = useState(false);
  const [addingPayment, setAddingPayment] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const pending = pendingGamePurchase(applicationId, skuId, catalog);
    if (pending && activity) { setError(t("TfxqUO")); return; }
    if (pending) { transaction.current = pending; setCheckout(pending.checkout); return; }
    prepareGameCheckout(applicationId, skuId, gift, catalog).then((value) => {
      if (delivery) value.delivery = delivery;
      if (active) { transaction.current = new GamePurchaseTransaction(value); setCheckout(value); }
    }, (reason) => { if (active) { setError(reason); setUnreachable(reason instanceof TypeError || reason instanceof DiscordAPIError && reason.status >= 500); } });
    return () => { active = false; };
  }, [applicationId, skuId, gift, catalog, delivery, attempt, activity]);
  const tx = transaction.current;
  const state = tx?.state ?? "review";
  const pending = state === "pending" || state === "authentication";
  const completed = state === "completed";
  const effectiveGift = checkout?.gift ?? gift;
  const { checking, denied } = useGameReviewEligibility(applicationId, skuId, !!checkout && !effectiveGift && !catalog && state === "review");
  const purchaseButtonText = payButtonText(t(effectiveGift ? "ouo4FK" : checkout?.preview.amount === 0 ? "302tKP" : "ExD0Ng"),
    checkout?.preview.checkout_context?.payment_sources, checkout?.sourceId);
  const { required: needsImmediate } = useCommerceImmediateDelivery();
  const giftCode = useGamePurchaseGiftCode(tx);
  if (completed && checkout) return <GameCommerceReceipt total={billingMoney(checkout.preview.amount, checkout.preview.currency)} applicationId={applicationId} skuId={skuId} applicationName={checkout.applicationName} itemName={checkout.sku.name}
    invoice={checkout.preview} gift={effectiveGift} catalog={checkout.catalog} product={product} giftCode={giftCode} giftRecipientId={giftRecipientId} delivered={checkout.delivery?.recipientId} onUse={onUse} onClose={onClose} error={error} />;
  async function changeReview(update: () => Promise<GameCheckout>) {
    if (lock.current || state !== "review") return;
    lock.current = true; setBusy(true); setError(""); setImmediate(false);
    try {
      const updated = await update();
      guardCheckout(updated);
      transaction.current = new GamePurchaseTransaction(updated); setCheckout(updated); setAddingPayment(false);
    } catch (reason) { setError(reason); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit() {
    if (!tx || !checkout || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      activity?.check();
      if (pending) await tx.resume();
      else await tx.submit(!needsImmediate || immediate, activity);
      guardCheckout(checkout);
      if (tx.state === "completed") await finishPurchase(tx, onCompleted);
    } catch (reason) {
      if (reason instanceof GamePriceChanged) { setCheckout(reason.checkout); setImmediate(false); }
      setError(reason);
    } finally { lock.current = false; setBusy(false); setRevision((value) => value + 1); }
  }
  const giftShopFailed = unreachable && gift && catalog === "collectibles";
  const needsSource = !!checkout && !checkout.testMode && gameAmountDue(checkout.preview) > 0 && !checkout.sourceId;
  return <Modal title={t(!checkout && error && giftShopFailed ? "p8+qtU" : state === "authentication" && effectiveGift && catalog === "collectibles" ? "lDbi6H" : "q9EGps")} className="gameCheckout" onClose={onClose} dismissable={!busy} size="medium"
    footer={!addingPayment && checkout && !denied ? <NeedsSource missing={!pending && needsSource}>
        <Button variant="success" submitting={busy} disabled={!pending && (checking || needsImmediate && !immediate || needsSource)} onClick={() => void submit()}>
          {pending ? t("wzzjk9") : purchaseButtonText}
        </Button></NeedsSource> : undefined}>
    {!checkout ? error ? <div role="alert">{giftShopFailed ? <><Heading variant="heading-xl/semibold">{t("i5SQ74")}</Heading><Text>{t("+2QBZX")}</Text></> : errorContent}
      <Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t(giftShopFailed ? "+hivLW" : "w3ND8L")}</Button></div> : <Spinner /> : <>
      {typeof checkout.catalog === "object" && "guildId" in checkout.catalog && <ProductBanner product={checkout.catalog.product} />}
      {(denied || addingPayment) && <h3>{checkout.sku.name}</h3>}
      {denied && !addingPayment ? <p role="alert">{t("IqlPbQ")}</p> : addingPayment ?
        <AddPaymentSource checkout={{ guildId: null, account: checkout.account }} eligiblePaymentGateways={checkout.sku.eligible_payment_gateways} busy={busy} onBusyChange={setBusy}
          onSaved={(saved) => changeReview(() => selectGamePayment(checkout, saved.id, saved))} onCancel={() => setAddingPayment(false)} /> :
        <GamePurchaseReview checkout={checkout} product={product} purchaseButtonText={purchaseButtonText} pending={pending} busy={busy} immediate={immediate}
          onImmediate={setImmediate} onAddPayment={() => setAddingPayment(true)} onSource={(id) => void changeReview(() => selectGamePayment(checkout, id))}
          onCurrency={(currency) => void changeReview(() => selectGameCurrency(checkout, currency))} onWallet={(value) => void changeReview(() => selectGameWallet(checkout, value))} />}
      {error && <div role="alert">{errorContent}</div>}
    </>}
  </Modal>;
}

async function finishPurchase(tx: GamePurchaseTransaction, completed?: (purchase: GamePurchaseTransaction) => void | Promise<void>) {
  const { gift, catalog, applicationId } = tx.checkout;
  await Promise.all([!gift && !catalog && refreshCommerceEntitlements(applicationId), completed?.(tx)]);
  guardCheckout(tx.checkout);
}

function useGamePurchaseGiftCode(transaction: GamePurchaseTransaction | null): string | undefined {
  const [, render] = useState(0);
  useEffect(() => on<{ sku_id: string }>("GIFT_CODE_CREATE", (gift) => {
    if (transaction?.state === "completed" && transaction.checkout.gift && transaction.checkout.sku.id === gift.sku_id &&
      transaction.checkout.account === getCurrentUserId() && transaction.checkout.session === billingSessionId()) render((value) => value + 1);
  }), [transaction]);
  const code = transaction?.result?.gift_code;
  return typeof code === "string" ? code : code?.code;
}
const collectibleProduct = (catalog: GameCheckout["catalog"], gift: boolean, product?: ShopProduct) => catalog === "collectibles" && !gift ? product : undefined;

function useCollectedCopy(product: ShopProduct | undefined, invoice?: GameCheckout["preview"]) {
  const current = useShopPromotion(), [promotion] = useState(() => product ? checkoutOffer(current, invoice) : null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void laterOffer(promotion, abort.signal).then(setMore, () => undefined);
    return () => abort.abort();
  }, [promotion]);
  if (!product) return {};
  return collectedCopy(promotion, product, product.category_sku_id ? { sku_id: product.category_sku_id } : undefined, more);
}

interface GameCommerceReceiptProps {
  orbs?: boolean;
  delivered?: string;
  giftRecipientId?: string;
  applicationId: string; skuId: string; applicationName: string; itemName: string; gift?: boolean; catalog?: GameCheckout["catalog"]; product?: ShopProduct; giftCode?: string;
  total?: string;
  invoice?: GameCheckout["preview"];
  onUse?: () => Promise<void>; onClose: () => void; error?: string;
}
export function GameCommerceReceipt(props: GameCommerceReceiptProps) {
  if (typeof props.catalog === "object" && "guildId" in props.catalog) return <ServerReceipt order={props.catalog} total={props.total} onClose={props.onClose} />;
  if (typeof props.catalog === "object") return <Modal aria-label={t("se5gLj")} className="gameCommerceReceipt" onClose={props.onClose}
    footer={<Button fullWidth onClick={props.onClose}>{t("cpT0Cq")}</Button>}>
    <div className="gameCommerceReceiptContent">
      <h2>{t("se5gLj")}</h2>
      <p>{t("wK0IbP", { applicationName: props.applicationName, itemName: props.itemName })}</p>
    </div>
  </Modal>;
  return props.gift || props.catalog ? <PurchaseReceipt {...props} /> : <GameApplicationReceipt {...props} />;
}
function GameApplicationReceipt(props: GameCommerceReceiptProps) {
  const commands = useGameApplicationCommands(props.applicationId);
  return <PurchaseReceipt {...props} commands={commands} />;
}
export function useReceiptActions(onClose: () => void, onUse?: () => Promise<void>, commands?: GameApplicationCommands) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showGameHint, setShowGameHint] = useState(false);
  const [ignoreClose, setIgnoreClose] = useState(false);
  const timers = useRef<number[]>([]);
  const lock = useRef(false);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (reason) { if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(billingError(reason)); }
    finally { lock.current = false; setBusy(false); }
  }
  return {
    busy, error, showGameHint, ignoreClose, setBusy,
    useNow: onUse ? () => run(async () => { await onUse(); onClose(); }) : undefined,
    authorize: commands ? () => run(async () => {
      const flow = await commands.startAuthorization();
      timers.current.forEach(clearTimeout);
      const rpc = flow === "rpc";
      setShowGameHint(rpc); setIgnoreClose(rpc);
      timers.current = rpc ? [window.setTimeout(() => setIgnoreClose(false), 2000), window.setTimeout(() => setShowGameHint(false), 10000)] : [];
    }) : undefined,
    launch: commands ? () => run(() => commands.launchGame()) : undefined,
  };
}
function PurchaseReceipt({ applicationId, skuId, applicationName, itemName, gift = false, catalog, product, orbs, invoice, giftCode, giftRecipientId, delivered, onUse, onClose, error, commands }: GameCommerceReceiptProps & { commands?: GameApplicationCommands }) {
  const platforms = useCommercePlatforms(applicationId);
  useCommerceStore((state) => state.v);
  const sku = useCommerceStore.getState().listings.get(skuId)?.sku;
  const orbCount = catalog || gift ? 0 : useCommerceStore.getState().entitlements.get(applicationId)?.findLast((entry) => entry.sku_id === skuId)?.metadata?.orbs_reward ?? 0;
  const actions = useReceiptActions(onClose, onUse, commands);
  const [assetError, setAssetError] = useState("");
  const deliveredTo = delivered ? getUser(delivered) : undefined;
  const busy = actions.busy;
  useEffect(() => {
    if (catalog || sku) return;
    let active = true;
    loadCommerceListing(applicationId, skuId).catch((reason) => { if (active) setAssetError(billingError(reason)); });
    return () => { active = false; };
  }, [applicationId, skuId, catalog, sku]);
  const offer = useCollectedCopy(collectibleProduct(catalog, gift, product), invoice);
  const special = useSpecialReceipt(catalog && !gift ? skuId : undefined, onClose);
  const loading = commands != null && !commands.fetched || special === "loading";
  const receipt = special === "loading" ? undefined : special;
  const linked = commands?.hasAlreadyLinked === true;
  const canStartAuthorization = commands?.canStartAuthorization === true;
  const canLaunch = commands?.isLaunchable === true && !commands.isConnected;
  const collectible = !!catalog && !gift;
  const canUseNow = !!product && canApplyShopProduct(product) && !!onUse;
  const title = receipt?.title ?? offer.title ?? t(collectible ? orbs ? "YNaxMp" : "IMffmm" : gift && catalog ? delivered ? "zOmK9N" : "/s1xR7" : !gift && !catalog && !linked ? "GPAtvf" : "5glWta", { itemName });
  const social = sku?.tenant_metadata?.social_layer;
  const asset = !catalog && storeAssetURL(applicationId, social?.card_image_asset_id ?? sku?.thumbnail_asset_id, 512);
  const background = asset && storeAssetURL(applicationId, social?.card_background_image_asset_id, 1024);
  const footer = loading ? undefined : receipt ? <div className="gameCommerceReceiptActions">{receipt.actions}</div> : collectible ? <div className="gameCommerceReceiptActions">
    <Button variant={canUseNow ? "secondary" : "brand"} disabled={busy} onClick={() => { onClose(); openSettings("profiles"); }}>{t("2p2aYz")}</Button>
    {canUseNow && <Button submitting={busy} onClick={() => void actions.useNow?.()}>{t("MAS7uK")}</Button>}
  </div> : !gift && !linked && canStartAuthorization ? <Button fullWidth icon={ExperimentalGameControllerLinkIcon} submitting={busy} onClick={() => void actions.authorize?.()}>{t("VDAhr+")}</Button> :
    !gift && canLaunch ? <Button fullWidth icon={WindowLaunchIcon} submitting={busy} onClick={() => void actions.launch?.()}>{t("s+J8Dl")}</Button> :
    gift && !catalog || delivered || linked ? <Button fullWidth disabled={busy} onClick={onClose}>{t("cpT0Cq")}</Button> : undefined;
  return <Modal onClose={onClose} onClosing={() => actions.ignoreClose ? false : undefined} dismissable={!busy} paddingSize="lg" className={`gameCommerceReceipt${gift && catalog ? " gameCommerceGiftReceipt" : ""}`}
    aria-label={loading ? t("q9EGps") : title} footer={footer}>
    {loading ? <Spinner /> : <div className="gameCommerceReceiptContent">
      {!gift && product ? <div className={`gameCommerceReceiptGraphic gameCommerceReceiptGraphic-${product.type}`}><ShopPreview product={product} active /></div> : asset &&
        <div className="gameCommerceReceiptGraphic">
          {background && <img className="gameCommerceReceiptBackground" src={background} alt="" />}
          <img src={asset} alt={itemName} />
        </div>}
      <h2>{title}</h2>
      {receipt ? <p>{receipt.text}</p> : collectible ? <p>{offer.text ?? tx("4kp0AB", { itemName })}</p> : !gift && <p>{linked ? t("W2znvX", { skuName: itemName, applicationName }) : tx("fO4b1C", { applicationName, platforms_info: platforms })}</p>}
      {orbCount > 0 && <p className="checkoutOrbs"><OrbsIcon size="xs" aria-hidden /><span>{tx("0StwHe", { orbCount, $b: (children, key) => <b key={key}>{children}</b> })}</span></p>}
      {linked && <div className="gameCommerceReceiptStatus gameCommerceReceiptLinked"><span><CheckmarkSmallIcon size="xs" color="currentColor" /></span>
        <Text color="text-subtle">{t("LV+CXH")}</Text><Text variant="body-sm/medium">{applicationName}</Text></div>}
      {!gift && !catalog && !linked && <>
        <div className="gameCommerceReceiptStatus"><InlineNotice type="warning">{t("Plv1Xk")}</InlineNotice></div>
        {!canStartAuthorization && <p className="gameCommerceReceiptWarningText">{t("AYQq05", { applicationName })}</p>}
        <p className="gameCommerceReceiptDeadline">{t("TTj7ME", { numDays: 14 })}</p>
        {actions.showGameHint && <p className="gameCommerceReceiptGameHint">{t("HJJDr+")}</p>}
      </>}
      {gift && !catalog && deliveredTo && <p>{t("2VjPTw", { itemName, giftRecipient: deliveredTo.username })}</p>}
      {deliveredTo && <div className="gameCommerceDelivered"><Avatar src={userAvatarURL(deliveredTo)} size={24} aria-hidden /><strong>{getFriendNickname(deliveredTo.id) ?? displayName(deliveredTo)}</strong></div>}
      {giftCode && !delivered && <GameCommerceGiftDelivery giftCode={giftCode} giftRecipientId={giftRecipientId} onClose={onClose} onBusyChange={actions.setBusy} />}
    </div>}
    {(actions.error || assetError || error) && <p role="alert">{actions.error || assetError || error}</p>}
  </Modal>;
}
export function GameCommerceGiftDelivery({ giftCode, giftRecipientId, onClose, onBusyChange, target, onFailed }: {
  giftCode: string; giftRecipientId?: string; onClose: () => void; onBusyChange: (value: boolean) => void;
  target?: GiftPanel;
  onFailed?: (failed: boolean) => void;
}) {
  const [scope] = useState(commerceAccount);
  const masked = useStreamerMode((state) => state.enabled);
  const relationships = useRelationships();
  useUserStore((state) => state.v);
  const recipients = target?.recipientId ? [] : relationships.filter((relationship) => isFriend(relationship.id) && !isBlockedOrIgnored(relationship.id))
    .map((relationship) => getUser(relationship.id) ?? relationship.user).filter((user) => !user.bot && !user.system && user.id !== scope.account);
  const [selected, setRecipient] = useState(giftRecipientId);
  const recipient = target?.recipientId ?? recipients.find((user) => user.id === selected)?.id;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deliveries] = useState(() => new Map<string, { nonce: string; channelId?: string }>());
  const lock = useRef(false);
  async function send() {
    if (!recipient || lock.current) return;
    lock.current = true; setBusy(true); onBusyChange(true); setError(""); onFailed?.(false);
    try {
      guardCheckout(scope);
      target?.assertCurrent();
      if (!target?.recipientId && !isFriend(recipient) || isBlockedOrIgnored(recipient)) throw new Error(t("jo5Vbl"));
      let delivery = deliveries.get(recipient);
      if (!delivery) { delivery = { nonce: createNonce() }; deliveries.set(recipient, delivery); }
      delivery.channelId ??= target?.recipientId ? target.channelId : await openPrivateChannel(recipient, false, "Gifting");
      guardCheckout(scope);
      target?.assertCurrent();
      if (getDMChannelId(recipient) !== delivery.channelId || !target?.recipientId && !isFriend(recipient) || isBlockedOrIgnored(recipient)) throw new Error(t("jo5Vbl"));
      const message = await sendMessage(delivery.channelId, `https://discord.gift/${giftCode}`, { nonce: delivery.nonce, optimistic: false, location: "Gifting", allowedMentions: { parse: [] } });
      guardCheckout(scope);
      target?.assertCurrent();
      if (message?.channel_id !== delivery.channelId) throw new Error(t("jo5Vbl"));
      onClose();
    } catch { if (onFailed) onFailed(true); else setError(t("jo5Vbl")); }
    finally { lock.current = false; setBusy(false); onBusyChange(false); }
  }
  return <div className="gameCommerceGiftLink">
    {(target?.recipientId || recipients.length > 0) && <>
      {!target?.recipientId && <label>{t("MJw05f")}<Select value={recipient} disabled={busy} placeholder={t("J019jZ")} aria-label={t("MJw05f")}
        options={recipients.map((user) => ({ value: user.id, label: user.username }))} onChange={(value) => { setRecipient(value); setError(""); }} /></label>}
      <Button disabled={!recipient} submitting={busy} onClick={() => void send()}>{t("+EgwQn")}</Button>
      <p>{t("8/N3v3")}</p>
    </>}
    {error && <p role="alert">{error}</p>}
    <span>{t("/dG4NA")}</span>
    <div>{masked ? <span>{t("0RLn47")}</span> : <Anchor href={`https://discord.gift/${giftCode}`}>{`https://discord.gift/${giftCode}`}</Anchor>}<CopyButton text={`https://discord.gift/${giftCode}`} label={t("OpuAlK")} variant="link" /></div>
    <p>{t("QWKUpn")}</p>
  </div>;
}
const itemKinds: Readonly<Record<number, MessageKey>> = { [Kind.decoration]: "r29Oel", [Kind.effect]: "eTYAvF", [Kind.nameplate]: "of9bom", [Kind.frame]: "HzDn6w", [Kind.bundle]: "jM8/71" };
export function itemKind(catalog: GameCheckout["catalog"], product?: ShopProduct) {
  if (typeof catalog === "object") return t("guildId" in catalog ? "hewwdA" : "iZe9Wy");
  return t(catalog ? itemKinds[product?.type ?? -1] ?? "iZe9Wy" : "qwSlCO");
}
function GamePurchaseReview({ checkout, product, purchaseButtonText, pending, busy, immediate, onImmediate, onAddPayment, onSource, onCurrency, onWallet }: {
  checkout: GameCheckout; product?: ShopProduct; purchaseButtonText: string; pending: boolean; busy: boolean; immediate: boolean;
  onImmediate: (value: boolean) => void; onAddPayment: () => void; onSource: (id: string) => void; onCurrency: (currency: string) => void; onWallet: (value: boolean) => void;
}) {
  const { preview, sku } = checkout, named = typeof checkout.catalog !== "string", gateways = sku.eligible_payment_gateways, wallet = walletPaymentAmount(preview);
  const money = (amount: number) => billingMoney(amount, preview.currency);
  const recipient = checkout.delivery && getUser(checkout.delivery.recipientId);
  const art = storeAssetURL(checkout.applicationId, sku.tenant_metadata?.social_layer?.card_image_asset_id ?? sku.thumbnail_asset_id, 128);
  const promotion = useShopPromotion(), user = useCurrentUser();
  const shelfFailed = useDeveloperShelfFailed() && !checkout.catalog && !!getPublicActivity(checkout.applicationId)?.embedded_surfaces?.includes(0);
  const notice = checkout.catalog === "collectibles" ? checkoutNotice(checkoutOffer(promotion, preview), checkout.gift) : undefined;
  const reward = checkout.catalog ? 0 : preview.orbs_reward ?? 0;
  const nitro = !!product && shopDiscountSource(user), reduced = nitro && !!nitroPrice(product) && nitroPrice(product)?.amount !== regularPrice(product)?.amount;
  const lines: SummaryLine[] = [{ id: "sku", label: sku.name, amount: preview.subtotal },
    ...(preview.tax_inclusive ? [] : [{ ...taxLine(preview), label: t("/I8zmP") }]),
    ...(wallet > 0 ? [{ id: "wallet", kind: "discount" as const, label: t("bdF0KJ"), amount: -wallet }] : [])];
  return <div className="checkoutReview">
    {checkout.testMode && <InlineNotice type="warning">{t("OvMyMd")}</InlineNotice>}
    {shelfFailed && <InlineNotice type="critical" role="alert">{t("tAmECt")}</InlineNotice>}
    <CheckoutItem header={named ? checkout.applicationName : undefined} label={checkout.sku.name} description={itemKind(checkout.catalog, product)}
      target={recipient && tx("2PiTTi", { username: recipient.username, nickname: getFriendNickname(recipient.id) ?? displayName(recipient),
        avatar: <Avatar key="avatar" className="checkoutAvatar" src={userAvatarURL(recipient)} size={16} aria-hidden />, $b: (children, key) => <b key={key}>{children}</b> })}
      graphic={product ? <div className="checkoutPreview"><ShopPreview product={product} /></div> : art && <img src={art} alt="" />} price={reduced ? <Tooltip text={t(nitro === "xbox" ? "DePOcS" : "YUNJJa")}><span className="checkoutNitroPrice">{nitro === "xbox" ? <TagIcon size="xs" aria-hidden /> : <NitroWheelIcon size="xs" aria-hidden />}{money(preview.subtotal)}</span></Tooltip> : money(preview.subtotal)} />
    {notice && <p className="checkoutPromotion"><TextBadge expressive>{t("Fjpyfj")}</TextBadge>{notice}</p>}
    <PromotionTag tag={checkout.catalog === "collectibles" ? sequencedLabel(promotion, "CHECKOUT_OFFER_NOTICE", preview.orbs_reward) : null} />
    {reward > 0 && <div className="checkoutPromotion checkoutReward"><OrbsIcon size="xs" color="currentColor" aria-hidden />
      <Text variant="body-sm/medium" color="currentColor">{tx(checkout.gift ? "ZV+aS9" : "0StwHe", { orbCount: reward, $b: (children, key) => <b key={key}>{children}</b> })}</Text></div>}
    {pending ? <div role="status" aria-live="polite">{t("y7F0Re")}</div> : <>
      {!checkout.testMode && <><PaymentMethodSelect sources={checkout.sources.filter((entry) => entry.type !== 19)} contexts={preview.checkout_context?.payment_sources} value={checkout.sourceId}
        disabled={busy} unavailable={(source) => !!gateways?.length && !gateways.includes(source.payment_gateway)} offerPix={checkout.catalog === "collectibles" && !checkout.gift}
        currency={checkout.applyWalletBalance ? undefined : { value: preview.currency, allowed: preview.checkout_context?.allowed_currencies ?? [], onChange: onCurrency }} onChange={onSource} onAdd={onAddPayment} />
      {checkout.wallet && <Checkbox checked={checkout.applyWalletBalance} disabled={busy} onChange={onWallet}
        description={t("9Nb9Bz", { amount: billingMoney(checkout.wallet.balance, checkout.wallet.currency) })}>{t("febr+T")}</Checkbox>}</>}
      <OrderSummary lines={lines} currency={preview.currency} />
      <CheckoutTotal label={t("Zxav97")} value={money(gameAmountDue(preview))} />
      <GameCommercePurchaseLegal applicationId={checkout.applicationId} applicationName={checkout.applicationName} gift={checkout.gift} purchaseButtonText={purchaseButtonText} catalog={checkout.catalog}
        paymentSourceType={checkout.sources.find((source) => source.id === checkout.sourceId)?.type}
        busy={busy} immediate={immediate} onImmediate={onImmediate} />
    </>}
  </div>;
}
