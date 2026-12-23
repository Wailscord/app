import { useCallback, useState, type ReactNode } from "react";
import { Anchor } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { billingConstraintMessage, billingError, billingOrderConstraint, billingSessionId, billingSpendingLimited, BillingOrderFailure, currentBillingError, type BillingFailure, type BillingOrder } from "./data";
import { authorizationRequired, PurchaseAuthorization } from "./PurchaseAuthorization";
import { FamilyManagedNotice } from "../familyCenter/FamilyManagedNotice";

export function BillingOrderNotice({ order, scope, fallback = "P/VP9v", onRecovered }: { order: BillingOrder | undefined; fallback?: MessageKey; scope: { account: string; session: number }; onRecovered?: () => void }) {
  const account = useUserStore((state) => state.currentUserId);
  const gateway = useLurkingStore();
  if (!gateway.connected || scope.account !== account || scope.session !== billingSessionId()) return null;
  const constraint = billingOrderConstraint(order);
  if (constraint?.reason_code === 1046) return null;
  if (constraint) return <div role="alert">{constraint.reason_code === 1035 || constraint.reason_code === 1036 ?
    <FamilyManagedNotice billing onRecovered={onRecovered} /> : billingConstraintMessage(constraint, t(fallback))}</div>;
  if (!order?.error || order.status !== 1 && order.status !== 5) return null;
  const failure = new BillingOrderFailure(order);
  return <div role="alert">{billingSpendingLimited(failure.code) ? <FamilyManagedNotice billing onRecovered={onRecovered} /> : billingError(failure)}</div>;
}
const cardDeclined = 100054;
export function useBillingError(order?: BillingOrder, onRecovered?: () => void, otherCurrencies = false): [string, (error: unknown) => void, ReactNode] {
  const account = useUserStore((state) => state.currentUserId);
  const session = useLurkingStore((state) => state.generation);
  const [failure, setFailure] = useState<BillingFailure>();
  const reason = currentBillingError(failure, account, session, order);
  const error = reason && otherCurrencies && failure?.error instanceof DiscordAPIError && failure.error.code === cardDeclined ? `${reason} ${t("iWvwQS")}` : reason;
  const setError = useCallback((reason: unknown) => setFailure(reason == null || reason === "" ? undefined : { error: reason, account, session }), [account, session]);
  return [error, setError, error ? failureContent(failure?.error, error, () => setFailure(undefined), onRecovered) : error];
}
function failureContent(reason: unknown, message: string, clear: () => void, onRecovered?: () => void): ReactNode {
  if (!(reason instanceof DiscordAPIError)) return message;
  if (billingSpendingLimited(reason.code)) return <FamilyManagedNotice billing onRecovered={onRecovered} />;
  if (authorizationRequired(reason)) return <PurchaseAuthorization onAuthorized={clear} onClose={clear} />;
  if (reason.code === 100010) return tx("KXodvL", {
    helpdeskArticle: "https://support.discord.com/hc/en-us/articles/360017693772#docs-internal-guid-1731ba7c-7fff-87a1-c976-f62cc1cd2618",
    $link: (children: ReactNode, key: string, url?: string) => <Anchor key={key} href={url}>{children}</Anchor>,
  });
  return message;
}
