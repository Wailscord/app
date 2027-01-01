import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Select, Spinner, Text } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { getLocale, t } from "@/i18n";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { AddPaymentSource } from "../billing/AddPaymentSource";
import { PaymentMethodSelect } from "../billing/PaymentMethodSelect";
import { PriceChange } from "../billing/PriceChange";
import { currencyOptions } from "../billing/currencies";
import { useBillingError } from "../billing/BillingNotice";
import { billingMoney, type PaymentSource } from "../billing/data";
import { applyHostingChange, hostingChangeApplied, hostingPaymentOptions, reviewHostingChange, type HostingChange, type HostingChangeReview,
  type HostingMember } from "../billing/hostingManagement";

interface Props {
  member: HostingMember;
  session: PrivatePanelSession;
  close(): void;
  reload(): void;
}

function methodLabel(method: PaymentSource) {
  return method.last_4 ? `${method.brand ?? ""} ${t("QvBAQk", { last4: method.last_4 })}` :
    method.email ?? method.username ?? method.bank ?? t("azZaZa");
}

function LoadFailure({ retry }: { retry(): void }) {
  return <div className="hostingFailure"><InlineNotice type="critical" role="alert">{t("5mlOCW")}</InlineNotice>
    <Button variant="secondary" onClick={retry}>{t("5911Lb")}</Button></div>;
}

export function HostingPaymentDialog({ member, session, close, reload }: Props) {
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState<HostingChange>();
  const [updated, setUpdated] = useState<Awaited<ReturnType<typeof hostingPaymentOptions>>>();
  const options = useShopRequest(useCallback(() => hostingPaymentOptions(session, member), [session, member]));
  const row = updated ?? options.data;
  if (change) return <HostingChangeDialog session={session} member={member} change={change} close={() => setChange(undefined)} reload={reload}
    renewal={row?.price} source={change.kind === "source" ? row?.methods.find((method) => method.id === change.sourceId) : undefined} />;
  if (adding) return <Modal title={t("CpOiEO")} dismissable={!busy} onClose={() => setAdding(false)}>
    <AddPaymentSource checkout={{ guildId: null, account: session.account }} busy={busy} onBusyChange={setBusy}
      eligiblePaymentGateways={row?.gateways ?? undefined} onCancel={() => setAdding(false)} onSaved={async (source) => {
        const next = await hostingPaymentOptions(session, member);
        setUpdated(next);
        setAdding(false);
        if (next.methods.some((method) => method.id === source.id)) setChange({ kind: "source", sourceId: source.id });
      }} />
  </Modal>;
  return <Modal className="hostingBillingDialog" title={t("SgX7Ra")} onClose={close} footer={<Button onClick={close}>{t("i4jeWR")}</Button>}>
    {row ? <>
      <div className="appBillingMethods">
        <PaymentMethodSelect label={t("azZaZa")} sources={row.methods} value={row.sourceId} onAdd={() => setAdding(true)}
          onChange={(sourceId) => { if (sourceId !== row.sourceId) setChange({ kind: "source", sourceId }); }} />
        {row.currencies.length > 1 && <label>{t("0YjaXf")}<Select aria-label={t("0YjaXf")} value={member.target.currency}
          options={currencyOptions(row.currencies)}
          onChange={(currency) => { if (currency !== member.target.currency) setChange({ kind: "currency", currency }); }} /></label>}
      </div>
    </> : options.failed ? <LoadFailure retry={options.retry} /> : <Spinner />}
  </Modal>;
}

export function HostingChangeDialog({ member, session, change, renewal, source, close, reload }: Props & {
  change: HostingChange; renewal?: HostingChangeReview["price"]; source?: PaymentSource;
}) {
  const [intent] = useState(change);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, reload);
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    return () => controller.abort();
  }, []);
  const { data: review, failed, retry } = useShopRequest(useCallback(() => reviewHostingChange(session, member, intent), [session, member, intent]));
  const cancel = intent.kind === "cancel", resume = intent.kind === "resume";
  const title = t(cancel ? "TEYPNR" : resume ? "o96qbc" : intent.kind === "source" ? "SgX7Ra" : "eZFTbu");
  const date = new Date(member.target.end).toLocaleDateString(getLocale());
  const price = review?.price, amount = price && billingMoney(price.total, price.currency);
  const done = () => { if (!busy) { if (pending) reload(); else close(); } };
  async function confirm() {
    if (!active.current || busy || !review) return;
    const { signal } = active.current;
    setError("");
    setBusy(true);
    try {
      const verified = pending ? await hostingChangeApplied(session, review) : await applyHostingChange(session, review, setPending, signal);
      if (signal.aborted) return;
      if (verified) reload();
      else setError(t("+gWbn7"));
    } catch (reason) {
      if (!signal.aborted) setError(reason);
    } finally { if (!signal.aborted) setBusy(false); }
  }
  if (!cancel && !resume && price && (price.total !== renewal?.total || price.currency !== renewal.currency)) {
    return <PriceChange price={price} busy={busy} pending={pending} error={error && errorContent} onConfirm={() => void confirm()} onClose={done} />;
  }
  const subtitle = cancel ? t("XR1WrB", { date }) : resume && amount ? t("7n6Qq+", { date, price: amount }) : undefined;
  return <Modal title={title} subtitle={subtitle} size={cancel || resume ? "small" : "medium"} className="hostingBillingDialog" onClose={done} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={done}>{t(pending ? "i4jeWR" : cancel ? "zjfaGH" : "ETE/oC")}</Button>
    <Button variant={cancel && !pending ? "danger" : "brand"} disabled={!review || !cancel && !price} submitting={busy} onClick={confirm}>
      {t(pending ? "4E1M8D" : resume ? "iIvF2z" : "cY+Oob")}
    </Button>
  </>}>
    <Text variant="body-md/semibold">{member.server.name}</Text>
    {!cancel && !resume && price && <>
      {source && <Text>{methodLabel(source)}</Text>}
      <Text>{t("Ms+6Zq")}: {date}</Text>
      <Text>{t("KI7ERx")}: <strong>{amount}</strong></Text>
    </>}
    {!review && (failed ? <LoadFailure retry={retry} /> : <Spinner />)}
    {error && <div role="alert" className="subscriptionCheckoutError">{errorContent}</div>}
  </Modal>;
}
