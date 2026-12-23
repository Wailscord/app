import { useEffect, useRef, useState } from "react";
import { Button, Spinner, TextInput } from "@/components/common";
import { getLocale, t } from "@/i18n";
import { billingAccess, billingError, type PaymentSource } from "./data";
import { CardEnrollment, paymentProvider, PaymentStepError, tokenizeCard, type BillingAddress, type CardElement, type Stripe } from "./provider";
import { addressValid, emptyAddress, enrollmentLayout } from "./billingAddress";
import { BillingAddressFields } from "./BillingAddressFields";
import "./billing.css";

interface AddCardProps {
  checkout: { guildId: string | null; account: string }; busy: boolean; onBusyChange: (value: boolean) => void;
  onSaved: (source: PaymentSource) => Promise<void>; onCancel: () => void; allowedBillingAddressCountries?: readonly string[];
}

function useCard(checkout: AddCardProps["checkout"], sessionId: number, onError: (error: unknown) => void) {
  const mount = useRef<HTMLDivElement>(null);
  const card = useRef<CardElement | null>(null);
  const [provider, setProvider] = useState<Stripe>();
  const [complete, setComplete] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let instance: Stripe | undefined;
    setProvider(undefined); setComplete(false);
    async function mountCard() {
      billingAccess(checkout.guildId, checkout.account, sessionId);
      const stripe = await paymentProvider(undefined, controller.signal);
      instance = stripe;
      if (!active || !mount.current) { stripe.destroy(); return; }
      billingAccess(checkout.guildId, checkout.account, sessionId);
      const element = stripe.elements().create("card", (value) => { if (active) setComplete(value); });
      card.current = element;
      await element.mount(mount.current);
      if (active) setProvider(stripe);
    }
    void mountCard().catch((error: unknown) => { instance?.destroy(); if (active) onError(error); });
    return () => { active = false; controller.abort(); instance?.destroy(); card.current = null; };
  }, [attempt, checkout.guildId, checkout.account, sessionId, onError]);
  return { mount, card, provider, complete, restart: () => { setProvider(undefined); setAttempt((value) => value + 1); } };
}

export function AddCard({ checkout, busy, onBusyChange, onSaved, onCancel, allowedBillingAddressCountries }: AddCardProps) {
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [token, setToken] = useState<string>();
  const [address, setAddress] = useState<BillingAddress>({ ...emptyAddress, country: allowedBillingAddressCountries?.[0] ?? "" });
  const [error, setError] = useState<unknown>();
  const [enrollment] = useState(() => new CardEnrollment(checkout.guildId, checkout.account));
  const { mount, card, provider, complete, restart } = useCard(checkout, enrollment.sessionId, setError);
  const lifetime = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const next = async () => {
    if (!provider || !card.current) return;
    const id = await tokenizeCard(provider, card.current, name);
    billingAccess(checkout.guildId, checkout.account, enrollment.sessionId);
    lifetime.current.signal.throwIfAborted();
    setToken(id);
  };
  const save = async (cardToken: string) => {
    if (!provider) return;
    try {
      const source = await enrollment.save(provider, cardToken, { ...address, name }, lifetime.current.signal);
      await onSaved(source);
      billingAccess(checkout.guildId, checkout.account, enrollment.sessionId);
    } catch (error) {
      if (!enrollment.source && !(error instanceof PaymentStepError && error.step === "address")) setToken(undefined);
      throw error;
    }
  };
  const submit = async () => {
    if (busy) return;
    onBusyChange(true); setError(undefined);
    try {
      billingAccess(checkout.guildId, checkout.account, enrollment.sessionId);
      await (token ? save(token) : next());
    } catch (error) {
      if (lifetime.current.signal.aborted) return;
      setError(error);
      if (error instanceof Error && error.name === "AbortError") restart();
    } finally { onBusyChange(false); }
  };
  const back = () => {
    setError(undefined);
    if (token) { setToken(undefined); return; }
    lifetime.current.abort(); provider?.destroy(); onCancel();
  };
  return <form className="billingEnrollment" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <h3>{t(token ? "50Auo2" : "yMPCXL")}</h3>
    {error !== undefined && <div role="alert">{billingError(error)}{!provider && <Button variant="secondary" onClick={() => { setError(undefined); restart(); }}>{t("w3ND8L")}</Button>}</div>}
    <div className="billingEnrollmentStep" hidden={token !== undefined}>
      <div className="billingHostedCard" aria-label={t("cVyJ3o")} ref={mount} />
      {!provider && error === undefined && <Spinner aria-label={t("pfChQr")} />}
      <TextInput label={t("VUlFdU")} placeholder={t("yf7ms+")} name="name" autoComplete="cc-name" value={name} onChange={setName} disabled={busy}
        onBlur={() => setNameTouched(true)} error={nameTouched && !name ? t("lIkVsi") : undefined} />
    </div>
    {token && <BillingAddressFields address={address} onChange={setAddress} disabled={busy} countries={allowedBillingAddressCountries}
      layout={enrollmentLayout(1, getLocale())} />}
    <p>{t("h6V3uK")}</p>
    <div className="billingButtons"><Button variant="secondary" onClick={back}>{t("13/7kX")}</Button>
      <Button type="submit" submitting={busy} disabled={!provider || (token ? !addressValid(address) : !complete || !name)}>{t("PDTjLN")}</Button></div>
  </form>;
}
