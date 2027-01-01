import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Clickable, Heading, Spinner, Text, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallDownIcon, ChevronSmallLeftIcon, ChevronSmallRightIcon, ChevronSmallUpIcon, GiftIcon, NitroWheelIcon, OrbsIcon, ShopIcon, XSmallIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { fetchInvoiceLinks, fetchReceipts, invoiceAccess, receiptPayment, receiptTag, receiptTitle, refundText, RefundPolicy, supportURL,
  type InvoiceLinks, type Receipt, type ReceiptPayment, type Refund } from "@/stores/actions/billingHistory";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useApplicationAuthorization } from "@/stores/applicationAuthorization";
import { useExperimentBucket } from "@/stores/experiments";
import { useGuild } from "@/stores/guild";
import { guildIconURL } from "@/utils";
import { formatDate } from "@/utils/dates";
import { billingError, billingMoney, externalSubscription } from "@/views/billing/data";
import { PaymentSourceSummary } from "@/views/billing/PaymentSourceSummary";
import { openReceiptDownload } from "@/views/billing/ReceiptDownload";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { gatewayName } from "@/views/nitroSubscription/model";
import { GameItemInfo, GuildProductBenefits, GuildProductRows, useListing } from "./ReceiptProducts";
import { Category } from "./ui";
import "./purchaseHistory.css";

const PAGE = 10;

function Amount({ amount, currency }: { amount: number; currency: string }) {
  if (currency === "discord_orb") return <span className="receiptOrbs"><OrbsIcon size="custom" width={16} height={16} />{t("YMor7k", { count: amount })}</span>;
  return <>{billingMoney(amount, currency)}</>;
}

function ReceiptLine({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <li><div>{label}</div><div>{children}</div></li>;
}

function PaymentId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return <Tooltip text={t(copied ? "7eIrA2" : "Mdk9+A")} hideOnClick={false} labelChild={false}>
    <button type="button" className="receiptPaymentId wc-focus-ring" onMouseEnter={() => setCopied(false)}
      onClick={() => { void navigator.clipboard.writeText(value).then(() => setCopied(true)); }}>{value}</button>
  </Tooltip>;
}

function PaymentMethod({ payment }: { payment: ReceiptPayment }) {
  if (payment.payment_gateway === 8) return <div className="receiptMethod"><OrbsIcon size="custom" width={20} height={20} /><Text variant="body-md/semibold">{t("ElYQFS")}</Text></div>;
  const source = payment.payment_source ?? (payment.payment_gateway === 6 ? { id: payment.id, type: 18, payment_gateway: 6 } : undefined);
  return source ? <PaymentSourceSummary source={source} showLabels /> : null;
}

const paymentTags = { 1: "lYbZzz", 2: "ZBb6NK", 3: "YQv9Li" } as const;
function Payments({ receipt: { payments, currency } }: { receipt: Receipt }) {
  if (payments.length === 1) return <PaymentMethod payment={payments[0]} />;
  return <>{payments.map((payment) => {
    const tag = paymentTags[payment.tag as keyof typeof paymentTags];
    return <div key={payment.id} className="receiptPayment"><PaymentMethod payment={payment} /><div>
      {tag && <Text tag="span" variant="footnote/semibold" color="none" className="receiptPaymentTag" data-tone={payment.tag === 3 ? "critical" : "positive"}>{t(tag)}</Text>}
      <Text tag="span" color="text-subtle"><Amount amount={payment.amount} currency={payment.currency ?? currency} /></Text>
    </div></div>;
  })}</>;
}

function Invoice({ session, receipt }: { session: PrivatePanelSession; receipt: Receipt }) {
  const [links, setLinks] = useState<InvoiceLinks>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const access = invoiceAccess(receipt);
  if (!access) return null;
  if (typeof access === "object") return <Text className="receiptInvoice" variant="body-sm/normal" color="text-subtle">{t(access.note)}</Text>;
  if (access === "receipt") return <div className="receiptInvoice"><button type="button" className="anchor anchorUnderlineOnHover"
    onClick={() => openReceiptDownload(receipt.id, receiptPayment(receipt)?.payment_source?.billing_address?.country ?? "")}>{t("onRIxS")}</button></div>;
  const open = async (credit: boolean) => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const loaded = await fetchInvoiceLinks(session, receipt.id);
      setLinks(loaded);
      const link = credit ? loaded.refundInvoiceLinks[0] : loaded.invoiceLink;
      if (link) openContentLink(link);
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === "AbortError")) setError(billingError(failure));
    } finally { setBusy(false); }
  };
  return <div className="receiptInvoice">
    {links ? <><Anchor href={links.invoiceLink}>{t("R0xzCN")}</Anchor>
      {links.refundInvoiceLinks.map((link) => <Anchor key={link} href={link}>{t("3x6NGw")}</Anchor>)}</>
      : <><button type="button" className="anchor anchorUnderlineOnHover" disabled={busy} onClick={() => void open(false)}>{t("R0xzCN")}</button>
        {receipt.has_refund_invoice_urls && <button type="button" className="anchor anchorUnderlineOnHover" disabled={busy} onClick={() => void open(true)}>{t("3x6NGw")}</button>}</>}
    {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
  </div>;
}

function RefundInfo({ refund }: { refund: Refund }) {
  const url = supportURL();
  const Icon = refund.eligible ? CheckmarkLargeIcon : XSmallIcon;
  return <section>
    <Heading variant="heading-md/semibold">{t("n/27pr")}</Heading>
    <div>{tx(refundText(refund), { supportURL: url, dateLimit: refund.window?.days ?? 0 })}</div>
    {refund.policy !== RefundPolicy.IN_GAME_ITEM && <div className="receiptRefund">
      <div>{refund.window && <>
        <Heading variant="heading-sm/medium">{t("H0RNz4")}</Heading>
        <div className="receiptRefundDays"><Icon size="custom" width={16} height={16} color="currentColor" />{t("7dtXa/", { daysSincePurchase: refund.window.days_since_purchase })}</div>
      </>}</div>
      <Anchor href={url}>{t("re5nOB")}</Anchor>
    </div>}
  </section>;
}

function ReceiptDetails({ session, receipt }: { session: PrivatePanelSession; receipt: Receipt }) {
  const { currency, guild_product: product, game_item: item, refund } = receipt;
  const listing = product?.guild_id ? { guildId: product.guild_id, listingId: product.listing_id } : undefined;
  const details = useListing(session.account, listing);
  return <div className="receiptDetails">
    <section>
      <Heading variant="heading-md/semibold">{t("nyzoFb")}</Heading>
      <Payments receipt={receipt} />
      <ul>
        {receipt.subtotal != null && <>
          <ReceiptLine label={receipt.description}><Amount amount={receipt.subtotal} currency={currency} /></ReceiptLine>
          <ReceiptLine label={t("QgWXht")}><Amount amount={receipt.tax} currency={currency} /></ReceiptLine>
        </>}
        <ReceiptLine label={t("txajQG")}><Amount amount={receipt.total} currency={currency} /></ReceiptLine>
        {receipt.amount_refunded > 0 && <>
          <ReceiptLine label={t("A+I0AP")}><Amount amount={-receipt.amount_refunded} currency={currency} /></ReceiptLine>
          <ReceiptLine label={t("xER6Wi")}><Amount amount={receipt.net} currency={currency} /></ReceiptLine>
        </>}
        <ReceiptLine label={t("UQim+r")}><PaymentId value={receipt.id} /></ReceiptLine>
        {listing && <GuildProductRows listing={listing} product={details} />}
      </ul>
    </section>
    {product?.delisted ? <InlineNotice type="warning" action={{ text: t("zoztQA"), onClick: () => openContentLink(supportURL()) }}>{t("3AvulN")}</InlineNotice>
      : listing && <GuildProductBenefits product={details} />}
    <Invoice session={session} receipt={receipt} />
    {item && <GameItemInfo receipt={receipt} item={item} />}
    {refund && <RefundInfo refund={refund} />}
  </div>;
}

function ReceiptIcon({ receipt }: { receipt: Receipt }) {
  const app = receipt.sku?.application;
  const guild = useGuild(app?.guild_id ?? "");
  switch (receipt.icon) {
    case 1: return <div className="receiptNitroIcon" aria-hidden>
      <img alt="" width={24} height={24} src={proxied("https://cdn.discordapp.com/assets/content/1da56878f12f10b79b5ef130d0a55e5ded8c8dc5dc29723c27059772a3e42670.svg")} />
      <NitroWheelIcon size="custom" width={16} height={16} color="white" />
    </div>;
    case 2: return <div className="receiptNitroIcon receiptBasicIcon" aria-hidden><NitroWheelIcon size="custom" width={16} height={16} color="var(--icon-default)" /></div>;
    case 3: return <ShopIcon size="custom" width={20} height={20} color="currentColor" aria-hidden />;
    case 4: return app ? <AppIcon app={app} size={24} /> : null;
    case 5: {
      const src = guild && guildIconURL(guild, 24);
      return src ? <img className="receiptGuildIcon" src={src} width={24} height={24} alt="" /> : app ? <AppIcon app={app} size={24} /> : null;
    }
    default: return null;
  }
}

function ReceiptRow({ session, receipt }: { session: PrivatePanelSession; receipt: Receipt }) {
  const [expanded, setExpanded] = useState(false);
  const { hasAlreadyLinked } = useApplicationAuthorization(receipt.game_item ? receipt.sku?.application?.id ?? null : null);
  const tag = receiptTag(receipt, hasAlreadyLinked);
  const Chevron = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <div className="receipt" data-expanded={expanded}>
    <Clickable className="receiptSummary wc-focus-ring" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Text className="receiptDate" variant="body-sm/normal" color="currentColor">{formatDate(Date.parse(receipt.created_at), "MM/DD/YYYY")}</Text>
      <div className="receiptName">
        <ReceiptIcon receipt={receipt} />
        <div>{receiptTitle(receipt)}</div>
        {(receipt.is_gift || receipt.subscription?.type === 5) && <Tooltip text={t("QddTpm")}><span className="receiptGift"><GiftIcon size="custom" width={16} height={16} color="currentColor" /></span></Tooltip>}
      </div>
      <div className="receiptAmount">
        {tag && <span className="receiptTag" data-tone={tag.tone}>{t(tag.label)}</span>}
        <span><Amount amount={receipt.net} currency={receipt.currency} /></span>
      </div>
      <Chevron size="md" color="currentColor" />
    </Clickable>
    {expanded && <ReceiptDetails session={session} receipt={receipt} />}
  </div>;
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".receiptSummary")];
  const index = rows.indexOf(event.target as HTMLElement);
  if (index < 0) return;
  event.preventDefault();
  rows[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
}

function ReceiptTable({ session, receipts, loadMore }: { session: PrivatePanelSession; receipts: Receipt[]; loadMore(): void }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(Math.ceil(receipts.length / PAGE), 1);
  const list = useRef<HTMLDivElement>(null);
  const go = (next: number) => {
    setPage(next);
    list.current?.scrollIntoView({ block: "nearest" });
    if (next >= pages - 2) loadMore();
  };
  return <div className="receiptPane">
    <div className="receiptHeader"><div className="receiptDate">{t("5t11BV")}</div><div className="receiptName">{t("yAAPb2")}</div><div className="receiptAmount">{t("6MqHXV")}</div></div>
    <div ref={list} onKeyDown={moveFocus}>{receipts.slice(page * PAGE, (page + 1) * PAGE).map((receipt) => <ReceiptRow key={receipt.id} session={session} receipt={receipt} />)}</div>
    <div className="receiptPages"><div>
      <Button variant="icon-only" size="small" icon={ChevronSmallLeftIcon} aria-label={t("vgfxaA")} disabled={page <= 0} onClick={() => go(page - 1)} />
      <Text variant="body-sm/medium">{t("bKI77c", { currentPage: page + 1 })}</Text>
      <Button variant="icon-only" size="small" icon={ChevronSmallRightIcon} aria-label={t("XiOHRX")} disabled={page >= pages - 1} onClick={() => go(page + 1)} />
    </div></div>
  </div>;
}

function useReceipts(session: PrivatePanelSession) {
  const [state, setState] = useState<{ receipts: Receipt[]; cursor?: string; status: "loading" | "ready" | "failed" }>({ receipts: [], status: "loading" });
  const loading = useRef(true);
  const mounted = useRef(true);
  const load = useCallback(async (before?: string) => {
    loading.current = true;
    try {
      const page = await fetchReceipts(session, before);
      if (mounted.current) setState((current) => ({ receipts: before ? [...current.receipts, ...page.receipts] : page.receipts, cursor: page.cursor, status: "ready" }));
    } catch {
      if (mounted.current && !before) setState({ receipts: [], status: "failed" });
    } finally { loading.current = false; }
  }, [session]);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, [load]);
  const loadMore = useCallback(() => { if (!loading.current && state.cursor) void load(state.cursor); }, [load, state.cursor]);
  return { ...state, loadMore };
}

function ExternalNotice({ gateway }: { gateway: number }) {
  const paymentGatewayName = gatewayName(gateway);
  const billingHistoryLink = gateway === 4 ? "https://play.google.com/store/account/orderhistory" : "https://support.apple.com/HT201266";
  return <div className="receiptExternal">
    <Text>{t("6mIX6s", { paymentGatewayName })}</Text>
    <Text variant="body-sm/normal" color="text-muted">{tx("eG0uZB", { paymentGatewayName, billingHistoryLink })}</Text>
  </div>;
}

export function PurchaseHistory({ session, nitroGateway, billingCountry }: { session: PrivatePanelSession; nitroGateway?: number | null; billingCountry?: string }) {
  const paused = useExperimentBucket("2026-03-block-purchases") === 1 || billingCountry === "RU";
  const { receipts, status, loadMore } = useReceipts(session);
  const external = nitroGateway != null && externalSubscription(nitroGateway);
  return <Category id="transactions" title={t("obLrcK")}>
    {paused && <InlineNotice type="warning">{tx("NYkcCh", { helpdeskArticle: "https://support.discord.com/hc/articles/4708041338391" })}</InlineNotice>}
    {status === "loading" ? <div className="billingFeedback"><Spinner aria-label={t("pfChQr")} /></div> : <>
      {external && <ExternalNotice gateway={nitroGateway} />}
      {receipts.length ? <ReceiptTable session={session} receipts={receipts} loadMore={loadMore} />
        : status === "failed" ? <Text role="alert" variant="body-sm/normal" color="text-subtle">{t("fb3n+4")}</Text>
        : !external && <Text variant="body-sm/normal" color="text-subtle">{t("GqvDkk")}</Text>}
    </>}
  </Category>;
}
