import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EmptyState, Spinner } from "@/components/common";
import { getLocale, t } from "@/i18n";
import { useCurrentUser } from "@/stores";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { subscriptionInventory } from "@/stores/actions/billing";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import type { PaymentSource } from "@/views/billing/data";
import type { AppSubscription } from "@/views/discoverApps/storeData";
import { Subscriptions } from "./AppSubscriptions";
import { useSettingsNavigation } from "./navigation";
import { NitroSettings } from "./NitroSettings";
import { PaymentMethods } from "./PaymentMethods";
import { PurchaseHistory } from "./PurchaseHistory";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { Panel } from "./ui";
import "./billing.css";
import "./other.css";

interface Overview { sources?: PaymentSource[] | null; nitro?: AppSubscription }

function BillingOverview() {
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => active.current));
  const [overview, setOverview] = useState<Overview>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let canceled = false;
    const update = (next: Overview) => { if (!canceled) setOverview((current) => ({ ...current, ...next })); };
    session.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources").then((sources) => update({ sources }), () => update({ sources: null }));
    subscriptionInventory(session).then((rows) => update({ nitro: rows.find((row) => row.type === 1 && !row.gift_subscription && row.status !== 4) }), () => undefined);
    return () => { canceled = true; };
  }, [session, attempt]);
  const { sources, nitro } = overview;
  return <Panel>
    <PaymentMethods session={session} sources={sources} nitroSource={nitro && nitro.status !== 3 ? nitro.payment_source_id : undefined}
      onChange={(change) => setOverview((current) => ({ ...current, sources: change(current.sources ?? []) }))} reload={() => setAttempt(attempt + 1)} />
    <PurchaseHistory session={session} nitroGateway={nitro?.payment_gateway} billingCountry={sources?.find((source) => source.default)?.billing_address?.country} />
  </Panel>;
}

export function BillingPage() {
  const { page } = useSettingsNavigation();
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const generation = useAccountSecurityGeneration();
  const connected = useLurkingStore((state) => state.connected);
  const auth = useUserStore((state) => state.authSession);
  if (hidden) return <Panel><EmptyState title={t("Br1ls3")}>{t("4nXLnE")}</EmptyState></Panel>;
  if (!user || !connected || !auth) return <Panel><Spinner aria-label={t("pfChQr")} /></Panel>;
  const key = `${user.id}:${generation}:${page}:${getLocale()}`;
  if (page === "subscriptions") return <Subscriptions key={key} />;
  if (page === "nitro") return <NitroSettings key={key} />;
  return <BillingOverview key={key} />;
}
