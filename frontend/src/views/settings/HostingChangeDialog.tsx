import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Anchor, Button, Modal, Select, Spinner, Text } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { AddPaymentSource } from "../billing/AddPaymentSource";
import { currencyOptions } from "../billing/currencies";
import { useBillingError } from "../billing/BillingNotice";
import { billingMoney, type PaymentSource } from "../billing/data";
import { applyHostingChange, hostingChangeApplied, hostingPaymentOptions, reviewHostingChange, type HostingChange, type HostingMember } from "../billing/hostingManagement";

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

export function HostingPaymentDialog({ member, session, close, reload }: Props) {
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState<HostingChange>();
  const [updated, setUpdated] = useState<Awaited<ReturnType<typeof hostingPaymentOptions>>>();
  const options = useShopRequest(useCallback(() => hostingPaymentOptions(session, member), [session, member]));
  const row = updated ?? options.data;
  if (change) return <HostingChangeDialog session={session} member={member} change={change} close={() => setChange(undefined)} reload={reload}
    source={change.kind === "source" ? row?.methods.find((method) => method.id === change.sourceId) : undefined} />;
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
        {!!row.methods.length && <label>{t("azZaZa")}<Select aria-label={t("azZaZa")} value={row.sourceId} placeholder={t("iA5vA1")}
          options={row.methods.map((method) => ({ value: method.id, label: methodLabel(method) }))}
          onChange={(sourceId) => { if (sourceId !== row.sourceId) setChange({ kind: "source", sourceId }); }} /></label>}
        {row.currencies.length > 1 && <label>{t("0YjaXf")}<Select aria-label={t("0YjaXf")} value={member.target.currency}
          options={currencyOptions(row.currencies)}
          onChange={(currency) => { if (currency !== member.target.currency) setChange({ kind: "currency", currency }); }} /></label>}
      </div>
      <Button variant="secondary" size="small" onClick={() => setAdding(true)}>{t("CpOiEO")}</Button>
    </> : options.failed ? <div role="alert" className="billingFeedback">{t("5mlOCW")}
      <Button variant="secondary" size="small" onClick={options.retry}>{t("5911Lb")}</Button></div> : <Spinner />}
  </Modal>;
}

export function HostingChangeDialog({ member, session, change, source, close, reload }: Props & { change: HostingChange; source?: PaymentSource }) {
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
  return <Modal title={title} className="hostingBillingDialog" onClose={done} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={done}>{t(pending ? "i4jeWR" : cancel ? "zjfaGH" : "ETE/oC")}</Button>
    <Button variant={cancel && !pending ? "danger" : "brand"} disabled={!review || !cancel && !price} submitting={busy} onClick={confirm}>
      {t(pending ? "4E1M8D" : resume ? "iIvF2z" : "cY+Oob")}
    </Button>
  </>}>
    <Text variant="body-md/semibold">{member.server.name}</Text>
    {cancel ? <Text>{t("XR1WrB", { date })}</Text> : resume ? amount && <Text>{t("7n6Qq+", { date, price: amount })}</Text> : price && <>
      {source && <Text>{methodLabel(source)}</Text>}
      <Text>{t("Ms+6Zq")}: {date}</Text>
      <Text>{t("KI7ERx")}: <strong>{amount}</strong> ({price.currency.toUpperCase()})</Text>
      {source && price.currency !== member.target.currency && <Text>{tx("oZBduD", { newCurrencyAndPrice: amount,
        helpCenterLink: "https://support.discord.com/hc/articles/4407269525911", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>}
    </>}
    {!review && (failed ? <div role="alert" className="billingFeedback">{t("5mlOCW")}<Button size="small" variant="secondary" onClick={retry}>{t("5911Lb")}</Button></div> : <Spinner />)}
    {error && <div role="alert" className="subscriptionCheckoutError">{errorContent}</div>}
  </Modal>;
}
