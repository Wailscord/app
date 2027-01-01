import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, Heading, Spinner, Text, TextInput } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { getLocale, t, type MessageKey } from "@/i18n";
import { PaymentTypeCashAppIcon, PaymentTypePayPalIcon, PaymentTypeVenmoIcon, PlusSmallIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { AddCard } from "./AddCard";
import { addressValid, emptyAddress, enrollmentLayout } from "./billingAddress";
import { BillingAddressFields } from "./BillingAddressFields";
import { GiftCardEnrollment } from "./GiftCardEnrollment";
import { billingError, type PaymentSource } from "./data";
import { allowedEnrollmentMethods, PaymentEnrollmentCanceled, PaymentSourceEnrollment, type EnrollmentAuthorization, type EnrollmentMethod, type PaymentSourceContext } from "./enrollment";
import { createHostedEnrollment, saveHostedEnrollment, type HostedEnrollment } from "./enrollmentSDK";
import { PaymentStepError, type BillingAddress } from "./provider";
import { PaymentSourceSummary } from "./PaymentSourceSummary";
import "./billing.css";

interface AddPaymentSourceProps {
  checkout: { guildId: string | null; account: string };
  busy: boolean;
  onBusyChange(value: boolean): void;
  onSaved(source: PaymentSource): Promise<void>;
  onCancel(): void;
  eligiblePaymentGateways?: number[];
}
const hostedMethods = new Set([2, 5, 11, 15, 16, 17, 20, 99]);

function useHostedEnrollment(method: EnrollmentMethod, enrollment: PaymentSourceEnrollment, attempt: number, venmoWebLogin: boolean, onError: (error: unknown) => void) {
  const mount = useRef<HTMLDivElement>(null);
  const provider = useRef<HostedEnrollment | undefined>(undefined);
  const [ready, setReady] = useState(!hostedMethods.has(method.type));
  useEffect(() => {
    if (!hostedMethods.has(method.type) || !mount.current) return;
    let current = true;
    const controller = new AbortController();
    setReady(false);
    createHostedEnrollment(method, enrollment, mount.current, controller.signal, venmoWebLogin).then((hosted) => {
      if (!current) { hosted.destroy(); return; }
      provider.current = hosted;
      setReady(true);
    }).catch((error: unknown) => { if (current) onError(error); });
    return () => { current = false; controller.abort(); provider.current?.destroy(); provider.current = undefined; };
  }, [method, enrollment, attempt, venmoWebLogin, onError]);
  return { mount, provider, ready };
}

function MockPendingAuthorization({ enrollment, onContinue }: { enrollment: PaymentSourceEnrollment; onContinue(): void }) {
  return <div className="billingButtons"><Button variant="secondary" onClick={async () => {
    const { finishMockPaymentAuthorization } = await import("./mockEnrollmentSDK");
    finishMockPaymentAuthorization(enrollment, false);
    onContinue();
  }}>Mock cancel authorization</Button><Button onClick={async () => {
    const { finishMockPaymentAuthorization } = await import("./mockEnrollmentSDK");
    finishMockPaymentAuthorization(enrollment, true);
    onContinue();
  }}>Mock approve authorization</Button></div>;
}

const connectText: Readonly<Record<number, { title: MessageKey; action: MessageKey; waiting: MessageKey; ready: MessageKey; connected?: MessageKey; done?: MessageKey }>> = {
  2: { title: "RVHDnH", action: "Djzd7L", waiting: "dte2M9", ready: "hopw7X" },
  11: { title: "bzQdwW", action: "4KoTLM", waiting: "2ouZDU", ready: "mIL6Jb", connected: "DowIre", done: "kmEvnR" },
  17: { title: "Gz1fyE", action: "9ALP8w", waiting: "CgVe/w", ready: "1MqcjI", connected: "ze/1yE", done: "VPOx7N" },
};
const bankMethods = new Set([5, 15]);

interface MethodStepProps {
  type: number; ready: boolean; busy: boolean; address: BillingAddress; email: string; authorization?: EnrollmentAuthorization;
  mount: RefObject<HTMLDivElement | null>; label: string; onName(value: string): void; onEmail(value: string): void;
}

function MethodStep({ type, ready, busy, address, email, authorization, mount, label, onName, onEmail }: MethodStepProps) {
  const connect = connectText[type];
  const account = authorization?.account;
  const text = connect && t(ready ? connect.ready : connect.waiting);
  return <>
    {type === 2 && <TextInput label={t("QQBAos")} prefix={<PaymentTypePayPalIcon size="sm" />} value={account ?? ""} readOnly placeholder={text} />}
    {connect?.connected && connect.done && <div className="billingConnect" role="status">
      {type === 11 ? <PaymentTypeVenmoIcon size="lg" /> : <PaymentTypeCashAppIcon size="lg" />}
      {account ? <><Heading variant={account.length < 25 ? "heading-xl/semibold" : "heading-lg/semibold"}>{t(connect.connected, { venmoUsername: account, cashtag: account })}</Heading>
        <Text variant="body-md/medium">{t(connect.done)}</Text></> : <Text variant="body-md/medium">{text}</Text>}
    </div>}
    {type === 5 && <TextInput label={t("w/qqKK")} placeholder={t("w/qqKK")} type="email" autoComplete="email" value={email} onChange={onEmail} disabled={busy} />}
    {bankMethods.has(type) && <TextInput label={t(type === 5 ? "yf7ms+" : "sN3wrd")} placeholder={t(type === 5 ? "yf7ms+" : "sN3wrd")} autoComplete="name"
      value={address.name} onChange={onName} disabled={busy} />}
    {bankMethods.has(type) && <Text variant="body-sm/semibold">{t(type === 5 ? "De3b8t" : "dFyV07")}</Text>}
    <div className="billingHostedMethod" ref={mount} aria-label={label} />
    {!ready && !connect && <Spinner aria-label={t("pfChQr")} />}
  </>;
}

function useMethodEnrollment({ enrollment, method, context, busy, onBusyChange, onSaved }: MethodEnrollmentProps) {
  const hosted = hostedMethods.has(method.type);
  const early = method.type in connectText || bankMethods.has(method.type);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(enrollment.pending);
  const [onAddress, setOnAddress] = useState(!hosted);
  const [authorization, setAuthorization] = useState<EnrollmentAuthorization>();
  const [address, setAddress] = useState<BillingAddress>({ ...emptyAddress,
    country: context.allowed_billing_address_countries.includes(context.store_country ?? "") ? context.store_country ?? "" : context.allowed_billing_address_countries[0] ?? "" });
  const [email, setEmail] = useState("");
  const [venmoWebLogin, setVenmoWebLogin] = useState(false);
  const { mount, provider, ready } = useHostedEnrollment(method, enrollment, attempt, venmoWebLogin, setError);
  const active = useRef(false);
  const working = useRef(false);
  const controller = useRef(new AbortController());
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; controller.current.abort(); enrollment.cancel(); };
  }, [enrollment]);
  const billingAddress = { ...address, email: email || undefined };
  const authorize = async () => {
    if (!provider.current) return;
    enrollment.assertMethod(method);
    const result = await provider.current.authorize(controller.current.signal, billingAddress);
    enrollment.assertAccess();
    if (!active.current) return;
    setAuthorization(result);
    const { address: known } = result;
    if (known?.country && context.allowed_billing_address_countries.includes(known.country)) {
      setAddress({ ...address, ...Object.fromEntries(Object.entries(known).filter(([, value]) => value)) });
    }
    if (bankMethods.has(method.type) || !result.account) setOnAddress(true);
  };
  const save = async () => {
    enrollment.assertMethod(method, billingAddress);
    const { signal } = controller.current;
    let { source } = enrollment;
    if (!source && enrollment.pending) source = await enrollment.resume();
    else if (!source && hosted && !early) {
      if (!provider.current) return;
      source = await saveHostedEnrollment(method, enrollment, provider.current, billingAddress, signal);
    } else source ??= await enrollment.save(method, billingAddress, authorization);
    if (signal.aborted) throw new PaymentEnrollmentCanceled();
    await onSaved(source);
  };
  const recover = (failure: unknown) => {
    setError(method.type === 17 && !authorization && !(failure instanceof PaymentEnrollmentCanceled) ? new Error(t("TJ8dDB")) : failure);
    if (enrollment.source || enrollment.pending || failure instanceof PaymentStepError && failure.step === "address") return;
    setAuthorization(undefined);
    if (hosted) { setOnAddress(false); setAttempt((value) => value + 1); }
  };
  const submit = async () => {
    if (busy || working.current) return;
    if (!onAddress && (authorization || !early)) { setOnAddress(true); return; }
    working.current = true;
    onBusyChange(true); setError(undefined);
    controller.current = new AbortController();
    try { await (onAddress ? save() : authorize()); }
    catch (failure) { if (active.current) recover(failure); }
    finally { working.current = false; if (active.current) setPending(enrollment.pending); onBusyChange(false); }
  };
  const back = () => {
    if (!onAddress || !hosted || busy || pending) { controller.current.abort(); enrollment.cancel(); return false; }
    setOnAddress(false); setError(undefined);
    if (bankMethods.has(method.type)) { setAuthorization(undefined); setAttempt(attempt + 1); }
    return true;
  };
  return { error, setError, retry: () => { setError(undefined); setAttempt(attempt + 1); }, pending, onAddress, authorization, address, setAddress, email, setEmail,
    venmoWebLogin, setVenmoWebLogin, mount, ready, submit, back };
}

interface MethodEnrollmentProps {
  enrollment: PaymentSourceEnrollment; method: EnrollmentMethod; context: PaymentSourceContext; busy: boolean;
  onBusyChange(value: boolean): void; onSaved(source: PaymentSource): Promise<void>;
}

function PaymentMethodEnrollment({ onCancel, ...props }: MethodEnrollmentProps & { onCancel(abandon: boolean): void }) {
  const { enrollment, method, context, busy } = props;
  const flow = useMethodEnrollment(props);
  const { error, pending, onAddress, authorization, address, email, ready } = flow;
  const connect = connectText[method.type];
  const label = method.type === 99 ? "Apple Pay / Google Pay / Link" : t(method.label);
  const missing = onAddress ? !addressValid(address) : bankMethods.has(method.type) && (!address.name || method.type === 5 && !email);
  return <form className="billingEnrollment" onSubmit={(event) => { event.preventDefault(); void flow.submit(); }}>
    <h3>{pending ? label : onAddress ? t("50Auo2") : connect ? t(connect.title) : method.type === 5 ? t("BW0R4v") : label}</h3>
    {error !== undefined && <div role="alert">{billingError(error)}{!ready && !pending && !onAddress && <Button variant="secondary" onClick={flow.retry}>{t("w3ND8L")}</Button>}</div>}
    {pending && <p role="status">{t("MlmB4M")}</p>}
    <div className="billingEnrollmentStep" hidden={pending || onAddress}>
      <MethodStep type={method.type} label={label} ready={ready} busy={busy} address={address} email={email} authorization={authorization} mount={flow.mount}
        onName={(name) => flow.setAddress({ ...address, name })} onEmail={flow.setEmail} />
      {method.type === 11 && !authorization && <Button variant="secondary" disabled={busy} onClick={() => { flow.setError(undefined); flow.setVenmoWebLogin(!flow.venmoWebLogin); }}>
        {flow.venmoWebLogin ? "Use Venmo QR code" : "Use Venmo web login"}</Button>}
    </div>
    {onAddress && !pending && <>
      <BillingAddressFields address={address} onChange={flow.setAddress} disabled={busy} countries={context.allowed_billing_address_countries}
        layout={enrollmentLayout(method.type, getLocale())} />
      {method.type === 20 && <TextInput label={t("w/qqKK")} type="email" autoComplete="email" value={email} onChange={flow.setEmail} disabled={busy} />}
    </>}
    {pending && isMock && <MockPendingAuthorization enrollment={enrollment} onContinue={() => void flow.submit()} />}
    <p>{t("h6V3uK")}</p>
    <div className="billingButtons"><Button variant="secondary" onClick={() => { if (!flow.back()) onCancel(busy || pending); }}>{t("13/7kX")}</Button>
      <Button type="submit" submitting={busy} disabled={!pending && (missing || !ready && !authorization)}>
        {t(pending ? "w3ND8L" : connect && !onAddress && !authorization ? connect.action : "PDTjLN")}</Button></div>
  </form>;
}

export function AddPaymentSource({ checkout, busy, onBusyChange, onSaved, onCancel, eligiblePaymentGateways }: AddPaymentSourceProps) {
  const [enrollment] = useState(() => new PaymentSourceEnrollment(checkout.guildId, checkout.account, eligiblePaymentGateways));
  const [context, setContext] = useState<PaymentSourceContext>();
  const giftCardsEnabled = useExperimentBucket("2026-02-gift-cards") === 1;
  const [giftCard, setGiftCard] = useState(false);
  const [method, setMethod] = useState<EnrollmentMethod>();
  const [source, setSource] = useState<PaymentSource>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const active = useRef(false);
  const working = useRef(false);
  useEffect(() => {
    active.current = true;
    enrollment.loadContext().then((context) => { if (active.current) setContext(context); }).catch((error: unknown) => { if (active.current) setError(billingError(error)); });
    return () => { active.current = false; enrollment.dispose(); };
  }, [enrollment, attempt]);
  const complete = async (saved: PaymentSource) => {
    enrollment.assertAccess();
    if (!source) showToast(t("VJPg+l"), { kind: "success" });
    setSource(saved);
    try { await onSaved(saved); enrollment.assertAccess(); }
    catch (error) { if (active.current) setError(billingError(error)); throw error; }
  };
  const retrySaved = async () => {
    if (!source || busy || working.current) return;
    working.current = true; onBusyChange(true); setError("");
    try { await complete(source); }
    catch (error) { if (active.current) setError(billingError(error)); }
    finally { working.current = false; onBusyChange(false); }
  };
  if (!context) return <div className="billingEnrollment"><h3>{t("CpOiEO")}</h3>
    {error ? <div role="alert">{error}<Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button></div> : <Spinner aria-label={t("pfChQr")} />}
    <Button variant="secondary" onClick={onCancel}>{t("4gTnU0")}</Button></div>;
  if (source) return <div className="billingEnrollment"><h3>{t("agiugx")}</h3>
    <PaymentSourceSummary source={source} showSubtext />
    {error && <div role="alert">{error}</div>}
    <div className="billingButtons"><Button variant="secondary" onClick={onCancel} disabled={busy}>{t("4gTnU0")}</Button>
      <Button onClick={() => void retrySaved()} submitting={busy}>{t("w3ND8L")}</Button></div></div>;
  if (giftCard) return <GiftCardEnrollment checkout={checkout} storeCountry={context.store_country} busy={busy} onBusyChange={onBusyChange}
    onSaved={complete} onCancel={() => setGiftCard(false)} />;
  if (method?.type === 1) return <AddCard checkout={checkout} busy={busy} onBusyChange={onBusyChange} onSaved={complete}
    onCancel={() => setMethod(undefined)} allowedBillingAddressCountries={context.allowed_billing_address_countries} />;
  if (method) return <PaymentMethodEnrollment key={method.type} enrollment={enrollment} method={method} context={context} busy={busy} onBusyChange={onBusyChange}
    onSaved={complete} onCancel={(abandon) => abandon ? onCancel() : setMethod(undefined)} />;
  const methods = allowedEnrollmentMethods(context, eligiblePaymentGateways);
  return <div className="billingEnrollment"><h3>{t("tywMsW")}</h3>
    <div className="billingMethodGrid">{methods.map((method) => <Button key={method.type} variant="secondary" fullWidth disabled={busy}
      onClick={() => { setError(""); setMethod(method); }}>{method.type === 99 ? "Apple Pay / Google Pay / Link" : t(method.label)}</Button>)}</div>
    {methods.length === 0 && <p role="status">{t("6d44F5")}</p>}
    {giftCardsEnabled && (!eligiblePaymentGateways?.length || eligiblePaymentGateways.includes(10)) &&
      <button type="button" className="billingGiftCard wc-focus-ring" disabled={busy} onClick={() => setGiftCard(true)}>
        <PlusSmallIcon color="var(--text-brand)" /><Text tag="span" variant="body-sm/medium" color="text-brand">{t("iBFPMf")}</Text></button>}
    <p>{t("h6V3uK")}</p><div className="billingButtons"><Button variant="secondary" onClick={onCancel}>{t("4gTnU0")}</Button></div>
  </div>;
}
