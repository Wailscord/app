import { useEffect, useRef } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { on } from "@/stores/dispatcher";
import { billingAccess, billingSessionId } from "./data";

interface Finished { load_id?: string; loadId?: string }
const waiting = new Map<string, () => void>();
on<Finished>("USER_PAYMENT_BROWSER_CHECKOUT_DONE", (event) => {
  const id = event.load_id ?? event.loadId;
  if (id) waiting.get(id)?.();
});

export async function openBrowserCheckout(account: string, planId: string, loadId: string) {
  const session = billingSessionId(), key = crypto.randomUUID();
  billingAccess(null, account, session);
  const { handoff_token: token } = await api<{ handoff_token: string }>("POST", "/auth/handoff", { key });
  billingAccess(null, account, session);
  const target = `/billing/premium/subscribe?${new URLSearchParams({ plan_id: planId, gift: "false", load_id: loadId })}`;
  const url = `https://discord.com/billing/login/handoff?${new URLSearchParams({ handoff_key: key, redirect_to: target, handoff_token: token })}`;
  if (!isMock) await Browser.OpenURL(url);
}

export function BrowserCheckout({ account, planId, loadId, onDone, onPayHere }: { account: string; planId: string; loadId: string; onDone(): void; onPayHere(problem?: unknown): void }) {
  const latest = useRef({ onDone, onPayHere });
  latest.current = { onDone, onPayHere };
  useEffect(() => {
    let current = true;
    waiting.set(loadId, () => latest.current.onDone());
    const timer = setTimeout(() => {
      openBrowserCheckout(account, planId, loadId).catch((problem: unknown) => { if (current) latest.current.onPayHere(problem); });
    }, 1000);
    return () => { current = false; clearTimeout(timer); waiting.delete(loadId); };
  }, [account, planId, loadId]);
  return <div className="browserCheckout">
    <Heading variant="heading-xl/semibold">{t("C4HYfy")}</Heading>
    <Text variant="body-md/normal">{t("xfG7Jp")}</Text>
    <Button variant="secondary" onClick={() => onPayHere()}>{t("4Qvmmj")}</Button>
  </div>;
}
