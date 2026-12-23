import { useEffect, useEffectEvent, useState } from "react";
import { Anchor, Button, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { on } from "@/stores/dispatcher";
import { billingError, purchaseToken } from "./data";

export const authorizationRequired = (error: unknown) => error instanceof DiscordAPIError && error.code === 100056;

export async function purchaseTokenHash(token = purchaseToken()): Promise<string> {
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))));
}

const waiting = new Set<(hash: string) => void>();
on<{ purchase_token_hash: string }>("USER_PAYMENT_CLIENT_ADD", (event) => { for (const listener of waiting) listener(event.purchase_token_hash); });

export function PurchaseAuthorization({ onAuthorized, onClose }: { onAuthorized(): void; onClose(): void }) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const authorized = useEffectEvent(onAuthorized);
  useEffect(() => {
    const listener = (authorizedHash: string) => {
      void purchaseTokenHash().then((hash) => { if (waiting.has(listener) && hash === authorizedHash) authorized(); });
    };
    waiting.add(listener);
    return () => { waiting.delete(listener); };
  }, []);
  async function resend() {
    setSent(true); setError("");
    try { await api("POST", "/store/email/resend-payment-verification", { purchase_token: purchaseToken() }); }
    catch (reason) { setSent(false); setError(billingError(reason)); }
  }
  return <Modal title={t("Q03WWV")} onClose={onClose} footer={<Button disabled>{t("g8vPzy")}</Button>}>
    <Text>{t("BxPxhI")}</Text>
    <Text>{t("Y3fdOp")}</Text>
    <Text>{t("Paa4v4")} {sent ? <span role="status">{t("StGVvC")}</span> : <Anchor onClick={() => void resend()}>{t("Ex7sk9")}</Anchor>}</Text>
    {error && <p role="alert">{error}</p>}
  </Modal>;
}
