import { useEffect, useState, type ReactNode } from "react";
import { Anchor, Button, Select, Text, Tooltip } from "@/components/common";
import { CircleInformationIcon, PlusSmallIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { useCurrentUser } from "@/stores/user";
import { currencyOptions } from "./currencies";
import { billingMoney, prepaidSourceTypes, type CheckoutSource, type PaymentSource } from "./data";
import { PaymentSourceSummary } from "./PaymentSourceSummary";
import "./checkout.css";

const addOption = "new_payment_source_id";
interface Balance { amount: number; currency: string }

function useGiftCardBalance(id: string | undefined): Balance | undefined {
  const [balance, setBalance] = useState<Balance & { id: string }>();
  useEffect(() => {
    if (!id) return;
    let mounted = true;
    api<{ balance: number; currency: string }>("GET", `/users/@me/billing/wallet/${id}/information`, undefined, { get_history: ["false"] })
      .then((wallet) => { if (mounted) setBalance({ id, amount: wallet.balance, currency: wallet.currency }); }, () => {});
    return () => { mounted = false; };
  }, [id]);
  return balance?.id === id ? balance : undefined;
}

function sourceHint(context: CheckoutSource | undefined): string | undefined {
  if (!context) return;
  if (!context.enabled) return t(context.disabled_reason === "payment_method_unsupported" ? "WJmme7" : "Kv+vV7");
  return context.relocation_info?.country ? t("pWSgIu") : undefined;
}

export function payButtonText(text: string, contexts: readonly CheckoutSource[] | undefined, id: string | null | undefined): string {
  return contexts?.some((context) => context.id === id && context.enabled && context.relocation_info?.country) ? t("7r4HPu") : text;
}

export function NeedsSource({ missing, children }: { missing: boolean; children: ReactNode }) {
  return missing ? <Tooltip text={t("L7jbQV")}><div className="checkoutNeedsSource">{children}</div></Tooltip> : children;
}

const newSource = 1;
function sourceNotice({ sources, contexts, selected, trial }: { sources: readonly PaymentSource[]; contexts: readonly CheckoutSource[]; selected?: PaymentSource; trial: boolean }): ReactNode {
  if (selected && trial && prepaidSourceTypes.has(selected.type)) return t("SvheW9");
  if (selected && trial && (selected.flags ?? 0) & newSource) return tx("d7ZLKA", { helpDeskArticle: "https://support.discord.com/hc/articles/4402712000663",
    $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> });
  const known = contexts.filter((context) => sources.some((source) => source.id === context.id));
  if (!known.length) return;
  if (!known.some((context) => context.enabled)) return t("3kMstB");
  const preferred = sources.find((source) => source.default);
  const replaced = preferred && selected && selected.id !== preferred.id && known.some((context) => context.id === preferred.id && !context.enabled);
  return replaced ? t("Y6lY0I") : undefined;
}

function RelocationWarning({ context }: { context: CheckoutSource | undefined }) {
  const relocation = context?.enabled ? context.relocation_info : undefined;
  if (!relocation?.country) return null;
  const country = new Intl.DisplayNames([getLocale()], { type: "region" }).of(relocation.country) ?? relocation.country;
  return <div className="checkoutRelocation" role="status">{tx(relocation.will_forfeit_gift_card_balance ? "DE+C4G" : "vcs3zU", { country,
    $p: (children: ReactNode, key: string) => <p key={key}>{children}</p>, $b: (children: ReactNode, key: string) => <b key={key}>{children}</b> })}</div>;
}

export interface PaymentMethodSelectProps {
  sources: readonly PaymentSource[];
  contexts?: readonly CheckoutSource[];
  value: string | null | undefined; disabled?: boolean; trial?: boolean; label?: string; hideLabel?: boolean;
  optional?: boolean;
  unavailable?(source: PaymentSource): boolean;
  currency?: { value: string; allowed: readonly string[]; onChange(currency: string): void };
  offerPix?: boolean;
  onChange(id: string): void; onAdd(): void;
}

const pixType = 20;
function PixOffer({ sources, disabled, onAdd }: Pick<PaymentMethodSelectProps, "sources" | "disabled" | "onAdd">) {
  const country = useCurrentUser()?.store_country?.country;
  if (country !== "BR" || sources.some((source) => source.type === pixType)) return null;
  return <button type="button" className="checkoutPix wc-focus-ring" disabled={disabled} onClick={onAdd}><PlusSmallIcon size="sm" color="currentColor" aria-hidden />{t("JPRQ9L")}</button>;
}

export function PaymentMethodSelect({ sources, contexts = [], value, disabled, optional, trial = false, label = t("u+Cw58"), hideLabel, unavailable, currency, offerPix, onChange, onAdd }: PaymentMethodSelectProps) {
  const balance = useGiftCardBalance(sources.find((source) => source.type === 19)?.id);
  const heading = !hideLabel && <Text variant="body-md/medium" color="text-strong">{label}</Text>;
  if (!sources.length) return <div className="checkoutPayment">{heading}
    <Button fullWidth variant={optional ? "secondary" : "brand"} disabled={disabled} onClick={onAdd}>{t(optional ? "IGU7El" : "eQ2bLp")}</Button>
    {offerPix && <PixOffer sources={sources} disabled={disabled} onAdd={onAdd} />}</div>;
  const selected = sources.find((source) => source.id === value);
  const notice = sourceNotice({ sources, contexts, selected, trial });
  const options = sources.map((source) => {
    const context = contexts.find((entry) => entry.id === source.id), hint = sourceHint(context);
    return { value: source.id, disabled: source.invalid || context?.enabled === false || unavailable?.(source),
      label: <span className="checkoutSource">
        <PaymentSourceSummary source={source} balance={balance && billingMoney(balance.amount, balance.currency)} />
        {hint && <Tooltip text={hint}><span><CircleInformationIcon size="xs" color="var(--text-muted)" aria-hidden /></span></Tooltip>}
      </span> };
  });
  return <div className="checkoutPayment">
    {heading}
    <Select aria-label={label} value={selected?.id} placeholder={t("rNF29q")} disabled={disabled} fullWidth
      options={[...options, { value: addOption, label: t("rNF29q") }]} onChange={(id) => { if (id === addOption) onAdd(); else onChange(id); }} />
    {notice && <Text variant="body-xs/normal" color="none" className="checkoutPaymentNotice"><CircleInformationIcon size="xs" aria-hidden /><span>{notice}</span></Text>}
    {currency && currency.allowed.length > 1 && <label className="checkoutCurrency"><Text tag="span" variant="body-md/medium" color="text-strong">{t("/AAR02")}</Text>
      <Select aria-label={t("/AAR02")} value={currency.value} disabled={disabled} options={currencyOptions(currency.allowed)} onChange={currency.onChange} fullWidth /></label>}
    {offerPix && <PixOffer sources={sources} disabled={disabled} onAdd={onAdd} />}
    <RelocationWarning context={contexts.find((entry) => entry.id === selected?.id)} />
  </div>;
}
